/**
 * 租户身份解析：从 Authorization Bearer 令牌还原 CloudBase Auth uid，并经 tenant_auth_resolve 映射租户与角色。
 * 复用约定：令牌窗口与 uid 候选提取沿用按 uid 平台核验口径（由注入的 verifyUid 调 CloudBase Auth 网关）；
 * 权限矩阵取自 @packages/contracts/permission 的 ROLE_PERMISSION_MATRIX，不在本模块重复定义。
 * 关键约束：仅接受 Bearer；令牌超长/非三段/exp 过期/iat 超过 7 天或为未来即 null；
 * 未绑定 tenant_user、已禁用或角色非 6 角色白名单一律 fail-closed 返回 null；不记录令牌与 uid 明文。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { getRolePermissions, type PermissionCodeValue } from '@packages/contracts/permission'
import { isRoleCode, type RoleCode } from '@packages/shared-types/roles'

/** 身份解析所需的令牌核验器：平台按 uid 核验成功返回原 uid，失败返回 null */
export type TokenUidVerifier = (uid: string, token: string) => Promise<string | null>

/** 租户身份查询端口：对应 tenant_auth_resolve RPC，入参为已核验 uid */
export type TenantResolveRpc = (uid: string) => Promise<unknown>

/** 租户身份：服务端守卫与业务函数共用的最小身份视图 */
export interface TenantIdentity {
    readonly uid: string
    readonly tenantId: number
    readonly roleCode: RoleCode
    readonly userName: string
    readonly storeIds: readonly number[]
    readonly permissions: readonly PermissionCodeValue[]
}

/** 身份解析入参 */
export interface TenantIdentityInput {
    readonly authorization: string | undefined
    readonly verifyUid: TokenUidVerifier
    readonly resolveIdentity: TenantResolveRpc
    readonly nowSeconds?: number
}

const MAX_TOKEN_LENGTH = 8192
const MAX_UID_LENGTH = 128
const MAX_IAT_AGE_SECONDS = 7 * 24 * 3600
const BEARER_PATTERN = /^Bearer\s+(\S+)$/iu

/** 从 Authorization 头提取 Bearer 令牌；非 Bearer 或空值返回 null */
export function extractBearerToken(authorization: string | undefined): string | null {
    if (typeof authorization !== 'string') return null
    const match = BEARER_PATTERN.exec(authorization.trim())
    if (match === null) return null
    const token = match[1]
    return token !== undefined && token.length > 0 ? token : null
}

/** base64url 解码：非法长度直接拒绝，交由 Node 标准库处理 */
function base64UrlDecode(value: string): string {
    if (value.length === 0 || value.length % 4 === 1) return ''
    return Buffer.from(value, 'base64url').toString('utf8')
}

/** 解码令牌并校验 exp/iat 窗口，返回去重后的 uid 候选；不验证签名（由 verifyUid 平台核验） */
function decodeUidCandidates(token: string, nowSeconds: number): readonly string[] | null {
    if (token.length === 0 || token.length > MAX_TOKEN_LENGTH) return null
    const parts = token.split('.')
    if (parts.length !== 3) return null
    let payload: unknown
    try {
        payload = JSON.parse(base64UrlDecode(parts[1] ?? '')) as unknown
    } catch {
        return null
    }
    if (!isRecord(payload)) return null
    const exp = payload['exp']
    const iat = payload['iat']
    if (typeof exp !== 'number' || !Number.isFinite(exp)) return null
    if (typeof iat !== 'number' || !Number.isFinite(iat)) return null
    if (exp <= nowSeconds) return null
    const age = nowSeconds - iat
    if (age < 0 || age > MAX_IAT_AGE_SECONDS) return null
    const candidates: string[] = []
    for (const key of ['uid', 'sub', 'user_id']) {
        const candidate = payload[key]
        if (typeof candidate !== 'string' || candidate.length === 0 || candidate.length > MAX_UID_LENGTH) continue
        if (!candidates.includes(candidate)) candidates.push(candidate)
    }
    return candidates.length > 0 ? candidates : null
}

/** 把 JSONB 数值或数字字符串收窄为正安全整数，非法返回 null */
function readPositiveInt(value: unknown): number | null {
    if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) return value
    if (typeof value === 'string' && /^[1-9]\d*$/u.test(value)) {
        const parsed = Number(value)
        return Number.isSafeInteger(parsed) ? parsed : null
    }
    return null
}

/** 解析 Bearer 会话并映射租户身份；任一步失败均返回 null（fail-closed） */
export async function resolveTenantIdentity(input: TenantIdentityInput): Promise<TenantIdentity | null> {
    const token = extractBearerToken(input.authorization)
    if (token === null) return null
    const nowSeconds = input.nowSeconds ?? Date.now() / 1000
    const candidates = decodeUidCandidates(token, nowSeconds)
    if (candidates === null) return null
    let uid: string | null = null
    for (const candidate of candidates) {
        try {
            const verified = await input.verifyUid(candidate, token)
            if (verified === candidate) {
                uid = verified
                break
            }
        } catch {
            return null
        }
    }
    if (uid === null) return null
    let raw: unknown
    try {
        raw = await input.resolveIdentity(uid)
    } catch {
        return null
    }
    if (!isRecord(raw)) return null
    if (raw['status'] !== 'ACTIVE') return null
    const tenantId = readPositiveInt(raw['tenantId'])
    const roleCode = raw['roleCode']
    if (tenantId === null || !isRoleCode(roleCode)) return null
    const rawStoreIds = Array.isArray(raw['storeIds']) ? raw['storeIds'] : []
    const storeIds: number[] = []
    for (const item of rawStoreIds) {
        const storeId = readPositiveInt(item)
        if (storeId !== null && !storeIds.includes(storeId)) storeIds.push(storeId)
    }
    const userName = typeof raw['userName'] === 'string' ? raw['userName'] : ''
    return { uid, tenantId, roleCode, userName, storeIds, permissions: getRolePermissions(roleCode) }
}
