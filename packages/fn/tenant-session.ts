/**
 * 租户会话解析器：把 Bearer Authorization 转为 tenant_users 身份（网关核验 + tenant_auth_resolve）。
 * 复用约定：网关 /auth/v1/user/me 按 uid 权威核验，成功结果按 token 哈希做 30 秒短缓存；
 * 身份 RPC 每次实时查询，确保禁用/改角色立即生效；RPC 客户端统一走 GATEWAY 接入模式。
 * 关键约束：不落盘 token 明文；网关/网络/结构异常一律 fail-closed；缓存命中仍须与候选 uid 一致。
 */
import { createTtlCache, isRecord, sha256Hex } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { resolveTenantIdentity, type TenantIdentity, type TokenUidVerifier } from './tenant-auth'

/** RPC 客户端配置：envId 必填，region/apiKey 按运行环境可选 */
export interface TenantRpcConfig {
    readonly envId: string
    readonly region?: string | null
    readonly apiKey?: string | null
}

/** RPC 调用端口：与 cloudsdkone RdbService.rpc 对齐的简化签名 */
export type RpcCaller = (fn: string, args?: Record<string, unknown>) => Promise<unknown>

const GATEWAY_VERIFY_TIMEOUT_MS = 5_000
const TOKEN_CACHE_TTL_MS = 30_000
const TOKEN_CACHE_MAX = 500
const UID_KEYS = ['sub', 'user_id', 'uid', 'id'] as const

/** 创建平台按 uid 核验器：调用 CloudBase Auth 网关 /auth/v1/user/me 校验令牌与用户状态 */
export function createGatewayUidVerifier(envId: string): TokenUidVerifier {
    const endpoint = `https://${envId}.api.tcloudbasegateway.com/auth/v1/user/me?client_id=${encodeURIComponent(envId)}`
    const cache = createTtlCache<string>(TOKEN_CACHE_TTL_MS, { maxEntries: TOKEN_CACHE_MAX })
    return async (candidate: string, token: string): Promise<string | null> => {
        const cacheKey = sha256Hex(token)
        const hit = cache.read(cacheKey)
        if (hit.hit) return hit.fresh === candidate ? hit.fresh : null
        try {
            const response = await fetch(endpoint, {
                method: 'GET',
                headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
                signal: AbortSignal.timeout(GATEWAY_VERIFY_TIMEOUT_MS),
            })
            if (!response.ok) return null
            const body: unknown = await response.json()
            if (!isRecord(body)) return null
            let uid = ''
            for (const key of UID_KEYS) {
                const value = body[key]
                if (typeof value === 'string' && value.length > 0) {
                    uid = value
                    break
                }
            }
            if (uid.length === 0) return null
            cache.set(cacheKey, uid)
            return uid === candidate ? uid : null
        } catch {
            return null
        }
    }
}

/** 创建租户 RPC 调用器：基于 cloudsdkone RdbService 的 GATEWAY 接入 */
export function createTenantRpcCaller(config: TenantRpcConfig): RpcCaller {
    const app = CloudBaseApp.getInstance({
        env: config.envId,
        ...(typeof config.region === 'string' && config.region.length > 0 ? { region: config.region } : {}),
        ...(typeof config.apiKey === 'string' && config.apiKey.length > 0 ? { accessKey: config.apiKey } : {}),
        endPointMode: 'GATEWAY',
    })
    const rdb = new RdbService(app)
    return async (fn: string, args: Record<string, unknown> = {}): Promise<unknown> => {
        const response = await rdb.rpc<unknown>(fn, args)
        if (response.error !== null) {
            throw new Error(response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`)
        }
        return response.data
    }
}

/** 创建租户身份解析函数：Bearer → 网关核验 → tenant_auth_resolve → 角色权限矩阵 */
export function createTenantIdentityResolver(
    config: TenantRpcConfig,
): (authorization: string | undefined) => Promise<TenantIdentity | null> {
    const verifyUid = createGatewayUidVerifier(config.envId)
    const callRpc = createTenantRpcCaller(config)
    return (authorization: string | undefined): Promise<TenantIdentity | null> =>
        resolveTenantIdentity({
            authorization,
            verifyUid,
            resolveIdentity: (uid) => callRpc('tenant_auth_resolve', { p_cloudbase_uid: uid }),
        })
}
