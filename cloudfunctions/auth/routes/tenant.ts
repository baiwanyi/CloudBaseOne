/**
 * 租户身份路由：Bearer 会话下的 currentUser、登录上报与 tenant_user/角色/登录日志管理端点。
 * 复用约定：Bearer 身份解析与 RPC 调用由依赖注入，端点只做参数校验、权限码判断与白名单 DTO 组装。
 * 关键约束：管理端点严格校验权限码（system:user / system:role / system:log）；tenant_id 一律取自身份，禁止请求体传入；
 * 响应不回传令牌与手机号明文；RPC 异常归一为 503，鉴权失败 401、越权 403、参数错误 400。
 */
import { isRecord, parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import {
    DEFAULT_TENANT_ID,
    getRolePermissions,
    PermissionCode,
    type PermissionCodeValue,
} from '@packages/contracts'
import type { TenantIdentity } from '@packages/fn'
import { isRoleCode, ROLE_CODES, ROLE_NAMES, type RoleCode } from '@packages/shared-types/roles'
import type { AuthScope } from '../middleware/context'
import type { RouteContext, RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import { failResult, okResult } from '../lib/response'

type TenantPayload = FunctionResponse<unknown, string>
type TenantRoute = RouteDefinition<AuthScope, TenantPayload>

/** 租户身份路由依赖：由入口装配真实实现，测试注入假实现 */
export interface TenantRouteDeps {
    readonly resolveIdentity: (authorization: string | undefined) => Promise<TenantIdentity | null>
    readonly callRpc: (fn: string, args?: Record<string, unknown>) => Promise<unknown>
}

interface AuthOutcome {
    readonly identity: TenantIdentity
}

/** 读取 Body 中必填字符串字段：去首尾空白并限制长度，非法返回 null */
function readRequiredString(body: Record<string, unknown>, key: string, maxLength = 128): string | null {
    const value = body[key]
    if (typeof value !== 'string') return null
    const trimmed = value.trim()
    return trimmed.length === 0 || trimmed.length > maxLength ? null : trimmed
}

/** 读取 Body 中可选字符串字段：非字符串或超长截断为空 */
function readOptionalString(body: Record<string, unknown>, key: string, maxLength = 200): string {
    const value = body[key]
    if (typeof value !== 'string') return ''
    return value.trim().slice(0, maxLength)
}

/** 读取分页参数：page ≥1 且 pageSize 限 1..100 */
function readPagination(body: Record<string, unknown>): { page: number; pageSize: number } {
    const pageValue = body['page']
    const sizeValue = body['pageSize']
    const page = typeof pageValue === 'number' && Number.isSafeInteger(pageValue) && pageValue > 0
        ? Math.min(pageValue, 100_000)
        : 1
    const pageSize = typeof sizeValue === 'number' && Number.isSafeInteger(sizeValue) && sizeValue > 0
        ? Math.min(sizeValue, 100)
        : 20
    return { page, pageSize }
}

/** 读取门店授权数组：仅接受正整数数组并去重，超长或非法返回 null */
function readStoreIds(body: Record<string, unknown>): number[] | null {
    const raw = body['storeIds']
    if (raw === undefined) return []
    if (!Array.isArray(raw) || raw.length > 200) return null
    const ids: number[] = []
    for (const item of raw) {
        if (typeof item !== 'number' || !Number.isSafeInteger(item) || item <= 0) return null
        if (!ids.includes(item)) ids.push(item)
    }
    return ids
}

/** 解析 Bearer 身份并检查所需权限码：失败返回可直接回写的错误结果 */
async function authorize(
    ctx: RouteContext<AuthScope>,
    deps: TenantRouteDeps,
    permission?: PermissionCodeValue,
): Promise<AuthOutcome | { readonly failure: DispatchResult<TenantPayload> }> {
    const identity = await deps.resolveIdentity(ctx.request.headers['authorization'])
    if (identity === null) {
        return { failure: failResult(ctx.scope.requestId, 'UNAUTHORIZED', '未登录或会话已失效', 401) }
    }
    if (permission !== undefined && !identity.permissions.includes(permission)) {
        return { failure: failResult(ctx.scope.requestId, 'FORBIDDEN', '权限不足', 403) }
    }
    return { identity }
}

/** 调用租户 RPC：异常写 info 级脱敏摘要并返回 503，不泄露底层错误文本 */
async function callRpc(
    ctx: RouteContext<AuthScope>,
    deps: TenantRouteDeps,
    fn: string,
    args: Record<string, unknown>,
): Promise<{ readonly data: unknown } | { readonly failure: DispatchResult<TenantPayload> }> {
    try {
        return { data: await deps.callRpc(fn, args) }
    } catch (error) {
        console.info(
            JSON.stringify({
                '[Auth]': 'tenant_rpc_failed',
                requestId: ctx.scope.requestId,
                rpc: fn,
                reason: error instanceof Error ? error.message.slice(0, 120) : 'unknown',
            }),
        )
        return {
            failure: failResult(ctx.scope.requestId, 'SERVICE_UNAVAILABLE', '认证数据服务暂不可用，请稍后重试', 503),
        }
    }
}

/** 写入登录流水：审计失败只记录 info 摘要，不阻断登录响应 */
async function recordLoginLog(
    ctx: RouteContext<AuthScope>,
    deps: TenantRouteDeps,
    input: {
        readonly tenantId: number
        readonly userName: string
        readonly status: 'SUCCESS' | 'FAILED'
        readonly failureReason: string
    },
): Promise<void> {
    try {
        await deps.callRpc('tenant_login_log_insert', {
            p_tenant_id: input.tenantId,
            p_user_name: input.userName,
            p_openid: '',
            p_ip: ctx.request.clientIp ?? '',
            p_user_agent: ctx.request.headers['user-agent'] ?? '',
            p_device_fingerprint: '',
            p_login_type: 'PASSWORD',
            p_status: input.status,
            p_failure_reason: input.failureReason,
        })
    } catch {
        console.info(
            JSON.stringify({
                '[Auth]': 'login_log_write_failed',
                requestId: ctx.scope.requestId,
                status: input.status,
            }),
        )
    }
}

/** 创建租户身份与管理路由 */
export function createTenantRoutes(deps: TenantRouteDeps): readonly TenantRoute[] {
    const currentUser: TenantRoute = {
        method: 'POST',
        path: '/currentUser',
        handler: async (ctx): Promise<DispatchResult<TenantPayload>> => {
            const auth = await authorize(ctx, deps)
            if ('failure' in auth) return auth.failure
            const { identity } = auth
            await recordLoginLog(ctx, deps, {
                tenantId: identity.tenantId,
                userName: identity.userName,
                status: 'SUCCESS',
                failureReason: '',
            })
            return okResult(ctx.scope.requestId, {
                authenticated: true,
                uid: identity.uid,
                tenantId: identity.tenantId,
                storeIds: [...identity.storeIds],
                permissions: [...identity.permissions],
                user: {
                    uid: identity.uid,
                    nickname: identity.userName,
                    avatar: '',
                    role: identity.roleCode,
                    permissions: [...identity.permissions],
                },
            })
        },
    }

    const loginReport: TenantRoute = {
        method: 'POST',
        path: '/internal/loginReport',
        handler: async (ctx): Promise<DispatchResult<TenantPayload>> => {
            const body = parseJsonObject(ctx.request.rawBody)
            const userName = readOptionalString(body, 'username', 128)
            const reason = readOptionalString(body, 'reason', 200) || 'LOGIN_REPORTED'
            await recordLoginLog(ctx, deps, {
                tenantId: DEFAULT_TENANT_ID,
                userName,
                status: 'FAILED',
                failureReason: reason,
            })
            return okResult(ctx.scope.requestId, { ok: true })
        },
    }

    const tenantUserList: TenantRoute = {
        method: 'POST',
        path: '/admin/tenantUser/list',
        handler: async (ctx): Promise<DispatchResult<TenantPayload>> => {
            const auth = await authorize(ctx, deps, PermissionCode.SYSTEM_USER)
            if ('failure' in auth) return auth.failure
            const body = parseJsonObject(ctx.request.rawBody)
            const keyword = readOptionalString(body, 'keyword', 128)
            const { page, pageSize } = readPagination(body)
            const outcome = await callRpc(ctx, deps, 'tenant_user_list', {
                p_tenant_id: auth.identity.tenantId,
                p_keyword: keyword,
                p_limit: pageSize,
                p_offset: (page - 1) * pageSize,
            })
            if ('failure' in outcome) return outcome.failure
            const raw = isRecord(outcome.data) ? outcome.data : {}
            const list = Array.isArray(raw['list']) ? raw['list'] : []
            const total = typeof raw['total'] === 'number' ? raw['total'] : 0
            return okResult(ctx.scope.requestId, { total, list, page, pageSize })
        },
    }

    const tenantUserUpsertHandler = (isUpdate: boolean) => async (
        ctx: RouteContext<AuthScope>,
    ): Promise<DispatchResult<TenantPayload>> => {
        const auth = await authorize(ctx, deps, PermissionCode.SYSTEM_USER)
        if ('failure' in auth) return auth.failure
        const body = parseJsonObject(ctx.request.rawBody)
        const uid = readRequiredString(body, 'uid', 128)
        if (uid === null) return failResult(ctx.scope.requestId, 'BAD_REQUEST', 'uid 不合法', 400)
        const rawRole = body['roleCode']
        let roleCode: RoleCode | null = isRoleCode(rawRole) ? rawRole : null
        if (roleCode === null) {
            if (!isUpdate) return failResult(ctx.scope.requestId, 'BAD_REQUEST', 'roleCode 不合法', 400)
            const lookup = await callRpc(ctx, deps, 'tenant_user_list', {
                p_tenant_id: auth.identity.tenantId,
                p_keyword: uid,
                p_limit: 10,
                p_offset: 0,
            })
            if ('failure' in lookup) return lookup.failure
            const rawList = isRecord(lookup.data) && Array.isArray(lookup.data['list']) ? lookup.data['list'] : []
            const found = rawList.find((item) => isRecord(item) && item['uid'] === uid)
            const foundRole = isRecord(found) ? found['roleCode'] : undefined
            if (!isRoleCode(foundRole)) return failResult(ctx.scope.requestId, 'NOT_FOUND', '用户不存在', 404)
            roleCode = foundRole
        }
        const userName = readOptionalString(body, 'userName', 64)
        const outcome = await callRpc(ctx, deps, 'tenant_user_upsert', {
            p_tenant_id: auth.identity.tenantId,
            p_cloudbase_uid: uid,
            p_user_name: userName,
            p_mobile: '',
            p_role_code: roleCode,
        })
        if ('failure' in outcome) return outcome.failure
        if (!isRecord(outcome.data)) {
            return failResult(ctx.scope.requestId, 'BAD_REQUEST', '角色编码或参数不合法', 400)
        }
        return okResult(ctx.scope.requestId, outcome.data)
    }

    const tenantUserCreate: TenantRoute = {
        method: 'POST',
        path: '/admin/tenantUser/create',
        handler: tenantUserUpsertHandler(false),
    }
    const tenantUserUpdate: TenantRoute = {
        method: 'POST',
        path: '/admin/tenantUser/update',
        handler: tenantUserUpsertHandler(true),
    }

    const tenantUserDisable: TenantRoute = {
        method: 'POST',
        path: '/admin/tenantUser/disable',
        handler: async (ctx): Promise<DispatchResult<TenantPayload>> => {
            const auth = await authorize(ctx, deps, PermissionCode.SYSTEM_USER)
            if ('failure' in auth) return auth.failure
            const body = parseJsonObject(ctx.request.rawBody)
            const uid = readRequiredString(body, 'uid', 128)
            if (uid === null) return failResult(ctx.scope.requestId, 'BAD_REQUEST', 'uid 不合法', 400)
            const outcome = await callRpc(ctx, deps, 'tenant_user_disable', {
                p_tenant_id: auth.identity.tenantId,
                p_cloudbase_uid: uid,
            })
            if ('failure' in outcome) return outcome.failure
            if (!isRecord(outcome.data)) {
                return failResult(ctx.scope.requestId, 'CONFLICT', '用户不存在或最后一个平台管理员不可禁用', 409)
            }
            return okResult(ctx.scope.requestId, outcome.data)
        },
    }

    const roleAssign: TenantRoute = {
        method: 'POST',
        path: '/admin/role/assign',
        handler: async (ctx): Promise<DispatchResult<TenantPayload>> => {
            const auth = await authorize(ctx, deps, PermissionCode.SYSTEM_ROLE)
            if ('failure' in auth) return auth.failure
            const body = parseJsonObject(ctx.request.rawBody)
            const uid = readRequiredString(body, 'uid', 128)
            const roleCode = body['roleCode']
            const storeIds = readStoreIds(body)
            if (uid === null || !isRoleCode(roleCode) || storeIds === null) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', 'uid、roleCode 或 storeIds 不合法', 400)
            }
            const outcome = await callRpc(ctx, deps, 'tenant_role_assign', {
                p_tenant_id: auth.identity.tenantId,
                p_cloudbase_uid: uid,
                p_role_code: roleCode,
                p_store_ids: storeIds,
            })
            if ('failure' in outcome) return outcome.failure
            if (!isRecord(outcome.data)) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '用户不存在或角色不合法', 400)
            }
            return okResult(ctx.scope.requestId, outcome.data)
        },
    }

    const roleMatrix: TenantRoute = {
        method: 'POST',
        path: '/admin/role/list',
        handler: async (ctx): Promise<DispatchResult<TenantPayload>> => {
            const auth = await authorize(ctx, deps, PermissionCode.SYSTEM_ROLE)
            if ('failure' in auth) return auth.failure
            return okResult(ctx.scope.requestId, {
                roles: ROLE_CODES.map((code) => ({
                    code,
                    name: ROLE_NAMES[code],
                    permissions: [...getRolePermissions(code)],
                })),
            })
        },
    }

    const loginLogs: TenantRoute = {
        method: 'POST',
        path: '/admin/loginLogs',
        handler: async (ctx): Promise<DispatchResult<TenantPayload>> => {
            const auth = await authorize(ctx, deps, PermissionCode.SYSTEM_LOG)
            if ('failure' in auth) return auth.failure
            const body = parseJsonObject(ctx.request.rawBody)
            const keyword = readOptionalString(body, 'keyword', 128)
            const status = readOptionalString(body, 'status', 16)
            const loginType = readOptionalString(body, 'loginType', 16)
            if (status !== '' && status !== 'SUCCESS' && status !== 'FAILED') {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', 'status 不合法', 400)
            }
            if (loginType !== '' && loginType !== 'PASSWORD' && loginType !== 'WECHAT') {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', 'loginType 不合法', 400)
            }
            const { page, pageSize } = readPagination(body)
            const outcome = await callRpc(ctx, deps, 'tenant_login_log_list', {
                p_tenant_id: auth.identity.tenantId,
                p_keyword: keyword,
                p_status: status,
                p_login_type: loginType,
                p_limit: pageSize,
                p_offset: (page - 1) * pageSize,
            })
            if ('failure' in outcome) return outcome.failure
            const raw = isRecord(outcome.data) ? outcome.data : {}
            const list = Array.isArray(raw['list']) ? raw['list'] : []
            const total = typeof raw['total'] === 'number' ? raw['total'] : 0
            return okResult(ctx.scope.requestId, { total, list, page, pageSize })
        },
    }

    return [
        currentUser,
        loginReport,
        tenantUserList,
        tenantUserCreate,
        tenantUserUpdate,
        tenantUserDisable,
        roleAssign,
        roleMatrix,
        loginLogs,
    ]
}
