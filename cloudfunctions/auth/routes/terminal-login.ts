/**
 * 小程序店员态登录与 openid 绑定路由：以微信登录码换 openid 并解析 tenant_user 角色签发短期终端令牌。
 * 复用约定：复用 @packages/fn 的 exchangeWxLoginCode、signTerminalSession 与 getRolePermissions；
 *           Web 管理绑定端点沿用现有会话权限守卫（system:user）。
 * 关键约束：未绑定/停用店员返回 403，密钥缺失返回 503；令牌 12 小时有效，不回显 openid 与手机号。
 */
import { isRecord, parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import {
    DEFAULT_TENANT_ID,
    getRolePermissions,
    PermissionCode,
} from '@packages/contracts'
import type { TenantIdentity } from '@packages/fn'
import type { RoleCode } from '@packages/shared-types/roles'
import { exchangeWxLoginCode, SceneCustomerError } from '@business-scene-customer'
import { signTerminalSession } from '@business-terminal-session'
import type { AuthFunctionConfig } from '../lib/config'
import type { AuthScope } from '../middleware/context'
import type { RouteContext, RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import { okResult, AuthRequestError } from '../lib/response'

type TerminalPayload = FunctionResponse<unknown, string>
type TerminalRoute = RouteDefinition<AuthScope, TerminalPayload>

export interface TerminalLoginDeps {
    readonly config: AuthFunctionConfig
    readonly resolveIdentity: (authorization: string | undefined) => Promise<TenantIdentity | null>
    readonly callRpc: (fn: string, args?: Record<string, unknown>) => Promise<unknown>
    readonly fetcher?: (input: string, init?: RequestInit) => Promise<Response>
}

interface StaffIdentity {
    readonly uid: string
    readonly tenantUserId: number
    readonly tenantId: number
    readonly userName: string
    readonly roleCode: RoleCode
    readonly status: string
}

function isRoleCode(value: unknown): value is RoleCode {
    return typeof value === 'string' && [
        'platform_admin', 'tenant_owner', 'store_manager', 'cashier', 'finance', 'support',
    ].includes(value)
}

function parseStaff(value: unknown): StaffIdentity | null {
    if (!isRecord(value)) return null
    const uid = value['uid']
    const tenantUserId = value['tenantUserId']
    const tenantId = value['tenantId']
    const userName = value['userName']
    const roleCode = value['roleCode']
    const status = value['status']
    if (
        typeof uid !== 'string' || uid.length === 0
        || typeof tenantUserId !== 'number' || typeof tenantId !== 'number'
        || typeof userName !== 'string' || !isRoleCode(roleCode) || status !== 'ACTIVE'
    ) {
        return null
    }
    return { uid, tenantUserId, tenantId, userName, roleCode, status }
}

async function authorize(ctx: RouteContext<AuthScope>, deps: TerminalLoginDeps): Promise<TenantIdentity> {
    const identity = await deps.resolveIdentity(ctx.request.headers['authorization'])
    if (identity === null) throw new AuthRequestError(401, 'AUTH_MISSING', '缺少访问凭据')
    if (!identity.permissions.includes(PermissionCode.SYSTEM_USER)) {
        throw new AuthRequestError(403, 'AUTH_FORBIDDEN', '权限不足，无法绑定店员')
    }
    return identity
}

export function createTerminalLoginRoutes(deps: TerminalLoginDeps): readonly TerminalRoute[] {
    return [
        {
            method: 'POST',
            path: '/public/mini-program/staff-login',
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> => {
                const body = parseJsonObject(ctx.request.rawBody)
                const wxLoginCode = body['wxLoginCode']
                if (typeof wxLoginCode !== 'string' || wxLoginCode.trim().length === 0 || wxLoginCode.length > 128) {
                    throw new AuthRequestError(400, 'PARAMS_INVALID', '请求字段 wxLoginCode 不合法')
                }
                if (
                    deps.config.wechatMiniAppId === null
                    || deps.config.wechatMiniAppSecret === null
                    || deps.config.terminalSessionKey === null
                ) {
                    throw new AuthRequestError(503, 'TERMINAL_SESSION_NOT_CONFIGURED', '店员登录凭据未配置')
                }
                let openid: string
                try {
                    openid = await exchangeWxLoginCode(
                        wxLoginCode.trim(),
                        { appId: deps.config.wechatMiniAppId, appSecret: deps.config.wechatMiniAppSecret },
                        deps.fetcher ?? globalThis.fetch,
                    )
                } catch (error) {
                    if (error instanceof SceneCustomerError) {
                        throw new AuthRequestError(error.status, error.code, error.message)
                    }
                    throw error
                }
                const resolved = await deps.callRpc('terminal_staff_resolve', {
                    p_tenant_id: DEFAULT_TENANT_ID,
                    p_openid: openid,
                })
                const staff = parseStaff(resolved)
                if (staff === null) {
                    throw new AuthRequestError(403, 'STAFF_NOT_BOUND', '当前微信未绑定门店店员账号')
                }
                const permissions = getRolePermissions(staff.roleCode)
                const issued = signTerminalSession({
                    uid: staff.uid,
                    tenantId: staff.tenantId,
                    roleCode: staff.roleCode,
                    permissions,
                    storeId: null,
                }, deps.config.terminalSessionKey)
                return okResult(ctx.scope.requestId, {
                    accessToken: issued.token,
                    expiresAt: issued.expiresAt,
                    user: {
                        uid: staff.uid,
                        tenantUserId: staff.tenantUserId,
                        userName: staff.userName,
                        roleCode: staff.roleCode,
                    },
                })
            },
        },
        {
            method: 'POST',
            path: '/admin/mini-program/staff-bind',
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> => {
                const identity = await authorize(ctx, deps)
                const body = parseJsonObject(ctx.request.rawBody)
                const tenantUserId = body['tenantUserId']
                const openid = body['openid']
                if (
                    typeof tenantUserId !== 'number' || !Number.isSafeInteger(tenantUserId) || tenantUserId <= 0
                    || typeof openid !== 'string' || openid.trim().length === 0 || openid.length > 128
                ) {
                    throw new AuthRequestError(400, 'PARAMS_INVALID', '请求参数不合法')
                }
                const value = await deps.callRpc('terminal_staff_bind', {
                    p_tenant_id: identity.tenantId,
                    p_openid: openid.trim(),
                    p_tenant_user_id: tenantUserId,
                    p_bound_by: identity.uid,
                })
                if (!isRecord(value) || value['ok'] !== true) {
                    const message = isRecord(value) && typeof value['message'] === 'string'
                        ? value['message']
                        : '店员绑定失败'
                    throw new AuthRequestError(400, 'BIND_FAILED', message)
                }
                return okResult(ctx.scope.requestId, value['data'])
            },
        },
    ]
}
