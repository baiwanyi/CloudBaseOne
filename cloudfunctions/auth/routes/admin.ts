/**
 * 用户与角色管理路由：提供用户分页/详情/资料更新/删除、角色 CRUD 与权限分配、权限字典查询。
 * 复用约定：会话解析、CSRF、写来源校验、限流与 V4 响应包络复用 auth 云函数既有实现；数据访问经 AdminDirectory 注入。
 * 关键约束：全部端点要求登录会话、CSRF 与精确权限码；禁止自删、删除最后一个管理员、修改内置角色权限；
 * 写操作记录脱敏审计摘要，参数经严格白名单校验后传入参数化 RPC。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { PermissionCode } from '@packages/contracts'
import { redactErrorText } from '@packages/fn'
import type { AdminDirectory } from '../lib/admin-directory'
import type { AuthFunctionConfig } from '../lib/config'
import type { RateLimiter } from '../lib/rate-limit'
import type { AuthStore } from '../lib/store'
import type { AuthScope } from '../middleware/context'
import type { PermissionLookup } from '../routes'
import type { RouteContext, RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import type { FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
import { failResult, okResult } from '../lib/response'
import { readSessionCookie, resolveAndRenew, verifyCsrfToken } from '../lib/session'
import { rejectUntrustedWrite } from '../routes'

/** 管理路由依赖：由 index.ts 装配后注入 */
export interface AdminRouteDependencies {
    readonly config: AuthFunctionConfig
    readonly store: AuthStore
    readonly permissions: PermissionLookup
    readonly limiter: RateLimiter
    readonly adminDirectory: AdminDirectory
}

/** V4 四字段响应载荷 */
type AuthPayload = FunctionResponse<unknown, string>

/** 角色 key 与权限码格式约束，与数据库字典保持一致 */
const ROLE_KEY_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/u
const PERMISSION_KEY_PATTERN = /^[a-z][a-z0-9_-]*:[a-z][a-z0-9_-]*$/u

/** 单次请求最大管理写入次数，低于登录限流阈值 */
const ADMIN_RATE_LIMIT = 20

/** 守卫结果：成功携带操作者 uid 与 sid，失败携带现成的拒绝响应 */
type GuardOutcome =
    | { readonly ok: true; readonly uid: string; readonly sid: string }
    | { readonly ok: false; readonly result: DispatchResult<AuthPayload> }

/** 数据访问结果：成功携带数据，失败携带归一后的拒绝响应 */
type DirectoryOutcome<T> =
    | { readonly ok: true; readonly data: T }
    | { readonly ok: false; readonly result: DispatchResult<AuthPayload> }

/** 读取必填字符串字段：缺失、非字符串、空串或超长返回 null */
function readRequiredString(body: Record<string, unknown>, key: string, maxLength: number): string | null {
    const value = body[key]
    return typeof value === 'string' && value.length > 0 && value.length <= maxLength ? value : null
}

/** 读取可选字符串字段：未出现时 present=false，空串合法用于清空资料 */
function readOptionalString(
    body: Record<string, unknown>,
    key: string,
    maxLength: number,
): { readonly present: boolean; readonly value: string } | null {
    if (!(key in body)) return { present: false, value: '' }
    const value = body[key]
    return typeof value === 'string' && value.length <= maxLength
        ? { present: true, value }
        : null
}

/** 读取整数：缺省使用默认值，非整数或越界返回 null */
function readInteger(
    body: Record<string, unknown>,
    key: string,
    defaultValue: number,
    min: number,
    max: number,
): number | null {
    if (!(key in body)) return defaultValue
    const value = body[key]
    return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null
}

/** 读取权限码数组：去重、校验格式与上限，非法返回 null */
function readPermissionKeys(body: Record<string, unknown>, key: string): string[] | null {
    if (!(key in body)) return []
    const value = body[key]
    if (!Array.isArray(value) || value.length > 200) return null
    const keys: string[] = []
    for (const item of value) {
        if (typeof item !== 'string' || !PERMISSION_KEY_PATTERN.test(item)) return null
        if (!keys.includes(item)) keys.push(item)
    }
    return keys
}

/** 记录管理操作审计摘要：仅保留 uid 前 8 位，不输出邮箱、手机号或令牌 */
function logAdminAction(requestId: string, operatorUid: string, action: string, target: string): void {
    console.info(
        JSON.stringify({
            '[Auth]': 'admin_action',
            requestId,
            operatorPrefix: operatorUid.slice(0, 8),
            action,
            target: target.slice(0, 8),
        }),
    )
}

/** 装配管理端点守卫：JSON 来源 + 会话 + CSRF + 操作者限流 + 精确权限码 */
function createGuard(deps: AdminRouteDependencies) {
    return async (
        ctx: RouteContext<AuthScope>,
        requiredPermission: string,
    ): Promise<GuardOutcome> => {
        const { config, store, limiter, permissions } = deps
        const requestId = ctx.scope.requestId
        const untrusted = rejectUntrustedWrite(ctx.request, config, requestId)
        if (untrusted !== null) return { ok: false, result: untrusted }
        const sid = readSessionCookie(ctx.request.headers['cookie'])
        if (sid === null) {
            return {
                ok: false,
                result: failResult(requestId, 'UNAUTHORIZED', '未登录或会话已失效', 401),
            }
        }
        const resolved = await resolveAndRenew(store, config, sid, Date.now())
        if (resolved === null) {
            return {
                ok: false,
                result: failResult(requestId, 'UNAUTHORIZED', '未登录或会话已失效', 401),
            }
        }
        if (!verifyCsrfToken(config, resolved.sid, ctx.request.headers['x-csrf-token'] ?? '')) {
            return { ok: false, result: failResult(requestId, 'FORBIDDEN', 'CSRF 校验失败', 403) }
        }
        const decision = await limiter.check(
            `auth:admin:${resolved.uid}`,
            Math.min(ADMIN_RATE_LIMIT, config.loginRateLimit),
            config.rateLimitWindowSeconds * 1000,
            ctx.request.startedAt,
        )
        if (!decision.allowed) {
            return {
                ok: false,
                result: decision.storageError === true
                    ? failResult(requestId, 'SERVICE_UNAVAILABLE', '认证服务暂时不可用，请稍后重试', 503)
                    : failResult(
                          requestId,
                          'RATE_LIMITED',
                          `请求过于频繁，请 ${decision.retryAfterSeconds} 秒后重试`,
                          429,
                      ),
            }
        }
        const keys = await permissions(resolved.uid)
        if (!keys.includes(requiredPermission)) {
            return { ok: false, result: failResult(requestId, 'FORBIDDEN', '权限不足', 403) }
        }
        return { ok: true, uid: resolved.uid, sid: resolved.sid }
    }
}

/** 归一化数据访问异常：非法权限码返回 400，其余记录脱敏摘要并返回 503 */
async function runDirectory<T>(
    requestId: string,
    operation: () => Promise<T>,
): Promise<DirectoryOutcome<T>> {
    try {
        return { ok: true, data: await operation() }
    } catch (error) {
        console.info(
            JSON.stringify({
                '[Auth]': 'admin_directory_failed',
                requestId,
                reason: redactErrorText(error, 200),
            }),
        )
        const message = error instanceof Error ? error.message : String(error)
        if (message.includes('权限码不存在') || message.includes('权限列表格式不合法')) {
            return { ok: false, result: failResult(requestId, 'BAD_REQUEST', '权限码不存在或格式不合法', 400) }
        }
        return {
            ok: false,
            result: failResult(requestId, 'SERVICE_UNAVAILABLE', '用户与角色数据服务暂不可用，请稍后重试', 503),
        }
    }
}

/** 构造管理面路由表：全部端点为 POST 并套统一守卫 */
export function createAdminRoutes(
    deps: AdminRouteDependencies,
): readonly RouteDefinition<AuthScope, AuthPayload>[] {
    const guard = createGuard(deps)
    const directory = deps.adminDirectory

    /** POST /auth/admin/users/list：用户分页与关键词检索 */
    const userList: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/admin/users/list',
        handler: async (ctx) => {
            const auth = await guard(ctx, PermissionCode.USER_READ)
            if (!auth.ok) return auth.result
            const body = parseJsonObject(ctx.request.rawBody)
            const page = readInteger(body, 'page', 1, 1, 10000)
            const pageSize = readInteger(body, 'pageSize', 20, 1, 100)
            const keyword = readOptionalString(body, 'keyword', 64)
            if (page === null || pageSize === null || keyword === null) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '分页参数或关键词不合法')
            }
            const outcome = await runDirectory(ctx.scope.requestId, () =>
                directory.listUsers({
                    keyword: keyword.value.trim(),
                    limit: pageSize,
                    offset: (page - 1) * pageSize,
                }),
            )
            return outcome.ok ? okResult(ctx.scope.requestId, outcome.data) : outcome.result
        },
    }

    /** POST /auth/admin/users/detail：按 uid 查询单个用户资料 */
    const userDetail: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/admin/users/detail',
        handler: async (ctx) => {
            const auth = await guard(ctx, PermissionCode.USER_READ)
            if (!auth.ok) return auth.result
            const body = parseJsonObject(ctx.request.rawBody)
            const uid = readRequiredString(body, 'uid', 128)
            if (uid === null) return failResult(ctx.scope.requestId, 'BAD_REQUEST', '用户标识不合法')
            const outcome = await runDirectory(ctx.scope.requestId, () => directory.findUser(uid))
            if (!outcome.ok) return outcome.result
            if (outcome.data === null) return failResult(ctx.scope.requestId, 'NOT_FOUND', '用户不存在', 404)
            return okResult(ctx.scope.requestId, outcome.data)
        },
    }

    /** POST /auth/admin/users/update：白名单资料更新，不触碰角色与密码 */
    const userUpdate: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/admin/users/update',
        handler: async (ctx) => {
            const auth = await guard(ctx, PermissionCode.USER_UPDATE)
            if (!auth.ok) return auth.result
            const body = parseJsonObject(ctx.request.rawBody)
            const uid = readRequiredString(body, 'uid', 128)
            const email = readOptionalString(body, 'email', 128)
            const nickname = readOptionalString(body, 'nickname', 64)
            const avatar = readOptionalString(body, 'avatar', 512)
            const phone = readOptionalString(body, 'phone', 32)
            if (uid === null || email === null || nickname === null || avatar === null || phone === null) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '用户资料字段不合法')
            }
            const outcome = await runDirectory(ctx.scope.requestId, () =>
                directory.updateUser({
                    uid,
                    ...(email.present ? { email: email.value } : {}),
                    ...(nickname.present ? { nickname: nickname.value } : {}),
                    ...(avatar.present ? { avatar: avatar.value } : {}),
                    ...(phone.present ? { phone: phone.value } : {}),
                }),
            )
            if (!outcome.ok) return outcome.result
            if (outcome.data === null) return failResult(ctx.scope.requestId, 'NOT_FOUND', '用户不存在', 404)
            logAdminAction(ctx.scope.requestId, auth.uid, 'user_update', uid)
            return okResult(ctx.scope.requestId, outcome.data)
        },
    }

    /** POST /auth/admin/users/delete：禁止自删与删除最后一个管理员，成功后吊销会话与刷新令牌 */
    const userDelete: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/admin/users/delete',
        handler: async (ctx) => {
            const auth = await guard(ctx, PermissionCode.USER_DELETE)
            if (!auth.ok) return auth.result
            const body = parseJsonObject(ctx.request.rawBody)
            const uid = readRequiredString(body, 'uid', 128)
            if (uid === null) return failResult(ctx.scope.requestId, 'BAD_REQUEST', '用户标识不合法')
            if (uid === auth.uid) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '不能删除当前登录账号', 403)
            }
            const outcome = await runDirectory(ctx.scope.requestId, () => directory.deleteUser(uid))
            if (!outcome.ok) return outcome.result
            if (!outcome.data) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '用户不存在或不允许删除最后一个管理员', 403)
            }
            await deps.store.revokeByUid(uid)
            await deps.store.revokeRefreshTokensByUid(uid)
            logAdminAction(ctx.scope.requestId, auth.uid, 'user_delete', uid)
            return okResult(ctx.scope.requestId, { ok: true })
        },
    }

    /** POST /auth/admin/roles/list：角色列表（含内联权限与用户数） */
    const roleList: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/admin/roles/list',
        handler: async (ctx) => {
            const auth = await guard(ctx, PermissionCode.ROLE_READ)
            if (!auth.ok) return auth.result
            const outcome = await runDirectory(ctx.scope.requestId, () => directory.listRoles())
            return outcome.ok ? okResult(ctx.scope.requestId, outcome.data) : outcome.result
        },
    }

    /** POST /auth/admin/roles/create：创建角色并指定权限码 */
    const roleCreate: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/admin/roles/create',
        handler: async (ctx) => {
            const auth = await guard(ctx, PermissionCode.ROLE_CREATE)
            if (!auth.ok) return auth.result
            const body = parseJsonObject(ctx.request.rawBody)
            const key = readRequiredString(body, 'key', 64)
            const name = readRequiredString(body, 'name', 128)
            const description = readOptionalString(body, 'description', 256)
            const permissionKeys = readPermissionKeys(body, 'permissionKeys')
            if (
                key === null || !ROLE_KEY_PATTERN.test(key) ||
                name === null || description === null || permissionKeys === null
            ) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '角色参数或权限码不合法')
            }
            const outcome = await runDirectory(ctx.scope.requestId, () =>
                directory.createRole({
                    key,
                    name,
                    description: description.value,
                    permissionKeys,
                }),
            )
            if (!outcome.ok) return outcome.result
            if (outcome.data === null) return failResult(ctx.scope.requestId, 'CONFLICT', '角色编码已存在', 409)
            logAdminAction(ctx.scope.requestId, auth.uid, 'role_create', key)
            return okResult(ctx.scope.requestId, outcome.data)
        },
    }

    /** POST /auth/admin/roles/update：更新角色名称与描述 */
    const roleUpdate: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/admin/roles/update',
        handler: async (ctx) => {
            const auth = await guard(ctx, PermissionCode.ROLE_UPDATE)
            if (!auth.ok) return auth.result
            const body = parseJsonObject(ctx.request.rawBody)
            const key = readRequiredString(body, 'key', 64)
            const name = readRequiredString(body, 'name', 128)
            const description = readOptionalString(body, 'description', 256)
            if (key === null || name === null || description === null) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '角色参数不合法')
            }
            const outcome = await runDirectory(ctx.scope.requestId, () =>
                directory.updateRole({
                    key,
                    name,
                    ...(description.present ? { description: description.value } : {}),
                }),
            )
            if (!outcome.ok) return outcome.result
            if (outcome.data === null) return failResult(ctx.scope.requestId, 'NOT_FOUND', '角色不存在', 404)
            logAdminAction(ctx.scope.requestId, auth.uid, 'role_update', key)
            return okResult(ctx.scope.requestId, outcome.data)
        },
    }

    /** POST /auth/admin/roles/delete：内置角色与已绑定用户的角色不可删除 */
    const roleDelete: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/admin/roles/delete',
        handler: async (ctx) => {
            const auth = await guard(ctx, PermissionCode.ROLE_DELETE)
            if (!auth.ok) return auth.result
            const body = parseJsonObject(ctx.request.rawBody)
            const key = readRequiredString(body, 'key', 64)
            if (key === null || !ROLE_KEY_PATTERN.test(key)) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '角色编码不合法')
            }
            const outcome = await runDirectory(ctx.scope.requestId, () => directory.deleteRole(key))
            if (!outcome.ok) return outcome.result
            if (!outcome.data) {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '内置角色或仍有用户绑定的角色不可删除', 403)
            }
            logAdminAction(ctx.scope.requestId, auth.uid, 'role_delete', key)
            return okResult(ctx.scope.requestId, { ok: true })
        },
    }

    /** POST /auth/admin/roles/permissions：原子覆盖角色权限，admin 权限恒为字典全量不可覆盖 */
    const rolePermissions: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/admin/roles/permissions',
        handler: async (ctx) => {
            const auth = await guard(ctx, PermissionCode.ROLE_UPDATE)
            if (!auth.ok) return auth.result
            const body = parseJsonObject(ctx.request.rawBody)
            const roleKey = readRequiredString(body, 'roleKey', 64)
            const permissionKeys = readPermissionKeys(body, 'permissionKeys')
            if (roleKey === null || !ROLE_KEY_PATTERN.test(roleKey) || permissionKeys === null) {
                return failResult(ctx.scope.requestId, 'BAD_REQUEST', '角色编码或权限码不合法')
            }
            if (roleKey === 'admin') {
                return failResult(ctx.scope.requestId, 'FORBIDDEN', '内置管理员角色权限不可修改', 403)
            }
            const outcome = await runDirectory(ctx.scope.requestId, () =>
                directory.setRolePermissions({ roleKey, permissionKeys }),
            )
            if (!outcome.ok) return outcome.result
            if (outcome.data === null) return failResult(ctx.scope.requestId, 'NOT_FOUND', '角色不存在', 404)
            logAdminAction(ctx.scope.requestId, auth.uid, 'role_permissions', roleKey)
            return okResult(ctx.scope.requestId, outcome.data)
        },
    }

    /** POST /auth/admin/permissions/list：权限字典只读列表 */
    const permissionList: RouteDefinition<AuthScope, AuthPayload> = {
        method: 'POST',
        path: '/admin/permissions/list',
        handler: async (ctx) => {
            const auth = await guard(ctx, PermissionCode.PERMISSION_READ)
            if (!auth.ok) return auth.result
            const outcome = await runDirectory(ctx.scope.requestId, () => directory.listPermissions())
            return outcome.ok ? okResult(ctx.scope.requestId, outcome.data) : outcome.result
        },
    }

    return [
        userList,
        userDetail,
        userUpdate,
        userDelete,
        roleList,
        roleCreate,
        roleUpdate,
        roleDelete,
        rolePermissions,
        permissionList,
    ]
}
