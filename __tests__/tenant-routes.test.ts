/**
 * 租户身份路由测试：覆盖 currentUser、登录上报与 tenantUser/角色/登录日志管理端点。
 * 复用约定：通过依赖注入假身份解析与 RPC 调用器，直接调用路由 handler，不连接网关或数据库。
 * 关键约束：无身份 401、缺权限 403、参数非法 400、最后管理员冲突 409；tenant_id 只取自身份且响应不含凭证。
 */
import { describe, expect, it } from 'vitest'
import { getRolePermissions } from '@packages/contracts'
import type { TenantIdentity } from '@packages/fn'
import type { RoleCode } from '@packages/shared-types/roles'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { createAuthScope, type AuthScope } from '../cloudfunctions/auth/middleware/context'
import { createTenantRoutes, type TenantRouteDeps } from '../cloudfunctions/auth/routes/tenant'

const NOW = 1_800_000_000_000

interface RpcCall {
    readonly fn: string
    readonly args: Record<string, unknown> | undefined
}

function makeIdentity(roleCode: RoleCode): TenantIdentity {
    return {
        uid: 'u1',
        tenantId: 1,
        roleCode,
        userName: '测试用户',
        storeIds: [2],
        permissions: getRolePermissions(roleCode),
    }
}

function makeContext(rawBody: string, authorization?: string): RouteContext<AuthScope> {
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/currentUser',
        path: '/currentUser',
        headers: {
            'content-type': 'application/json',
            'user-agent': 'vitest',
            ...(authorization === undefined ? {} : { authorization }),
        },
        query: {},
        rawBody,
        bodyBytes: 0,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
    return {
        request,
        scope: createAuthScope({ requestId: 'req-1', startedAt: NOW }),
        params: {},
    }
}

function makeDeps(
    identity: TenantIdentity | null = makeIdentity('platform_admin'),
    rpcResult: unknown = { total: 0, list: [] },
): { deps: TenantRouteDeps; calls: RpcCall[] } {
    const calls: RpcCall[] = []
    const deps: TenantRouteDeps = {
        resolveIdentity: async () => identity,
        callRpc: async (fn, args) => {
            calls.push({ fn, args })
            return rpcResult
        },
    }
    return { deps, calls }
}

function getRoute(deps: TenantRouteDeps, path: string) {
    const route = createTenantRoutes(deps).find((item) => item.path === path)
    if (route === undefined) throw new Error(`路由不存在: ${path}`)
    return route
}

describe('租户身份基础端点', () => {
    it('currentUser 返回角色权限并写入成功登录流水', async () => {
        const { deps, calls } = makeDeps()
        const route = getRoute(deps, '/currentUser')
        const result = await route.handler(makeContext('{}', 'Bearer token-1'))
        expect(result.status).toBe(200)
        expect(result.payload.result).toMatchObject({
            authenticated: true,
            uid: 'u1',
            tenantId: 1,
            storeIds: [2],
            user: { uid: 'u1', role: 'platform_admin' },
        })
        const logCall = calls.find((call) => call.fn === 'tenant_login_log_insert')
        expect(logCall?.args).toMatchObject({ p_tenant_id: 1, p_status: 'SUCCESS', p_login_type: 'PASSWORD' })
    })

    it('缺少有效身份时 currentUser 返回 401 且不写日志', async () => {
        const { deps, calls } = makeDeps(null)
        const route = getRoute(deps, '/currentUser')
        const result = await route.handler(makeContext('{}'))
        expect(result.status).toBe(401)
        expect(result.payload.code).toBe('UNAUTHORIZED')
        expect(calls).toHaveLength(0)
    })

    it('匿名登录上报写入失败流水并返回 ok', async () => {
        const { deps, calls } = makeDeps(null)
        const route = getRoute(deps, '/internal/loginReport')
        const result = await route.handler(
            makeContext(JSON.stringify({ username: 'alice', reason: 'BAD_CREDENTIALS' })),
        )
        expect(result.status).toBe(200)
        expect(result.payload.result).toEqual({ ok: true })
        expect(calls[0]?.fn).toBe('tenant_login_log_insert')
        expect(calls[0]?.args).toMatchObject({ p_status: 'FAILED', p_user_name: 'alice', p_tenant_id: 1 })
    })

    it('RPC 异常归一为 503 且不泄露底层错误', async () => {
        const { deps } = makeDeps(makeIdentity('platform_admin'), null)
        deps.callRpc = async () => {
            throw new Error('connect ECONNREFUSED 127.0.0.1')
        }
        const route = getRoute(deps, '/admin/tenantUser/list')
        const result = await route.handler(makeContext('{}', 'Bearer token-1'))
        expect(result.status).toBe(503)
        expect(result.payload.message).toBe('认证数据服务暂不可用，请稍后重试')
    })
})

describe('租户管理端点', () => {
    it('cashier 无 system:user 权限访问租户用户列表返回 403', async () => {
        const { deps } = makeDeps(makeIdentity('cashier'))
        const route = getRoute(deps, '/admin/tenantUser/list')
        const result = await route.handler(makeContext('{}', 'Bearer token-1'))
        expect(result.status).toBe(403)
        expect(result.payload.code).toBe('FORBIDDEN')
    })

    it('tenantUser 列表透传分页与身份租户', async () => {
        const { deps, calls } = makeDeps(makeIdentity('platform_admin'), { total: 2, list: [{ uid: 'u2' }] })
        const route = getRoute(deps, '/admin/tenantUser/list')
        const result = await route.handler(
            makeContext(JSON.stringify({ keyword: '张', page: 2, pageSize: 10 }), 'Bearer token-1'),
        )
        expect(result.status).toBe(200)
        expect(result.payload.result).toEqual({ total: 2, list: [{ uid: 'u2' }], page: 2, pageSize: 10 })
        expect(calls[0]).toMatchObject({
            fn: 'tenant_user_list',
            args: { p_tenant_id: 1, p_keyword: '张', p_limit: 10, p_offset: 10 },
        })
    })

    it('tenantUser 创建校验角色白名单与必填 uid', async () => {
        const { deps, calls } = makeDeps(makeIdentity('platform_admin'))
        const route = getRoute(deps, '/admin/tenantUser/create')
        const bad = await route.handler(
            makeContext(JSON.stringify({ uid: 'u2', roleCode: 'custom_role' }), 'Bearer token-1'),
        )
        expect(bad.status).toBe(400)
        expect(calls).toHaveLength(0)
        const ok = await route.handler(
            makeContext(JSON.stringify({ uid: 'u2', roleCode: 'cashier', userName: '小王' }), 'Bearer token-1'),
        )
        expect(ok.status).toBe(200)
        expect(calls[0]).toMatchObject({
            fn: 'tenant_user_upsert',
            args: { p_tenant_id: 1, p_cloudbase_uid: 'u2', p_user_name: '小王', p_role_code: 'cashier' },
        })
    })

    it('禁用不存在的用户或最后管理员时返回 409', async () => {
        const { deps } = makeDeps(makeIdentity('platform_admin'), null)
        const route = getRoute(deps, '/admin/tenantUser/disable')
        const result = await route.handler(makeContext(JSON.stringify({ uid: 'u2' }), 'Bearer token-1'))
        expect(result.status).toBe(409)
        expect(result.payload.code).toBe('CONFLICT')
    })

    it('角色分配校验 storeIds 并透传角色与门店', async () => {
        const { deps, calls } = makeDeps(makeIdentity('platform_admin'), { uid: 'u2', roleCode: 'finance' })
        const route = getRoute(deps, '/admin/role/assign')
        const bad = await route.handler(
            makeContext(JSON.stringify({ uid: 'u2', roleCode: 'finance', storeIds: ['x'] }), 'Bearer token-1'),
        )
        expect(bad.status).toBe(400)
        const ok = await route.handler(
            makeContext(JSON.stringify({ uid: 'u2', roleCode: 'finance', storeIds: [2, 3] }), 'Bearer token-1'),
        )
        expect(ok.status).toBe(200)
        expect(calls[0]).toMatchObject({
            fn: 'tenant_role_assign',
            args: { p_tenant_id: 1, p_cloudbase_uid: 'u2', p_role_code: 'finance', p_store_ids: [2, 3] },
        })
    })

    it('角色矩阵固定 6 角色且 support 无权读取', async () => {
        const forbidden = makeDeps(makeIdentity('support'))
        const denied = await getRoute(forbidden.deps, '/admin/role/list').handler(makeContext('{}', 'Bearer token-1'))
        expect(denied.status).toBe(403)
        const allowed = makeDeps(makeIdentity('platform_admin'))
        const result = await getRoute(allowed.deps, '/admin/role/list').handler(makeContext('{}', 'Bearer token-1'))
        expect(result.status).toBe(200)
        const roles = (result.payload.result as { roles: Array<{ code: string; permissions: string[] }> }).roles
        expect(roles.map((role) => role.code)).toEqual([
            'platform_admin', 'tenant_owner', 'store_manager', 'cashier', 'finance', 'support',
        ])
        expect(roles.find((role) => role.code === 'cashier')?.permissions).toEqual([])
        expect(roles.find((role) => role.code === 'store_manager')?.permissions).toContain('file:manage')
    })

    it('登录日志查询允许 support 只读并校验筛选值', async () => {
        const { deps, calls } = makeDeps(makeIdentity('support'), { total: 1, list: [{ id: 1 }] })
        const route = getRoute(deps, '/admin/loginLogs')
        const bad = await route.handler(makeContext(JSON.stringify({ status: 'UNKNOWN' }), 'Bearer token-1'))
        expect(bad.status).toBe(400)
        const ok = await route.handler(
            makeContext(JSON.stringify({ status: 'FAILED', loginType: 'PASSWORD' }), 'Bearer token-1'),
        )
        expect(ok.status).toBe(200)
        expect(calls[0]).toMatchObject({
            fn: 'tenant_login_log_list',
            args: { p_tenant_id: 1, p_status: 'FAILED', p_login_type: 'PASSWORD', p_limit: 20, p_offset: 0 },
        })
    })
})
