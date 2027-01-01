/**
 * 用户仪表盘偏好路由测试：覆盖 tenant_usermeta 读写、身份隔离、参数校验与 RPC 异常。
 * 复用约定：通过依赖注入假身份解析与 RPC 调用器直接调用路由 handler，不连接网关或数据库。
 * 关键约束：tenant_id 与 cloudbase_uid 只取登录身份；非法参数 400、无身份 401、RPC 异常 503。
 */
import { describe, expect, it } from 'vitest'
import { DASHBOARD_META_KEY, getRolePermissions } from '@packages/contracts'
import type { TenantIdentity } from '@packages/fn'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { createAuthScope, type AuthScope } from '../cloudfunctions/auth/middleware/context'
import { createDashboardRoutes } from '../cloudfunctions/auth/routes/dashboard'
import { type TenantRouteDeps } from '../cloudfunctions/auth/routes/tenant'

const NOW = 1_800_000_000_000

interface RpcCall {
    readonly fn: string
    readonly args: Record<string, unknown> | undefined
}

function makeContext(rawBody: string, path: string, authorization?: string): RouteContext<AuthScope> {
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: path,
        path,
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
    identity: TenantIdentity | null = {
        uid: 'u1',
        tenantId: 1,
        roleCode: 'platform_admin',
        userName: '测试用户',
        permissions: getRolePermissions('platform_admin'),
    },
    rpcResult: unknown = null,
): { deps: TenantRouteDeps; calls: RpcCall[] } {
    const calls: RpcCall[] = []
    return {
        deps: {
            resolveIdentity: async () => identity,
            callRpc: async (fn, args) => {
                calls.push({ fn, args })
                return rpcResult
            },
        },
        calls,
    }
}

function getRoute(deps: TenantRouteDeps, path: string) {
    const route = createDashboardRoutes(deps).find((item) => item.path === path)
    if (route === undefined) throw new Error(`路由不存在: ${path}`)
    return route
}

describe('用户仪表盘偏好端点', () => {
    it('读取已保存配置并携带会话推导的租户与 uid', async () => {
        const stored = { order: ['ContentOverview', 'PackageUsage'], hidden: ['MediaOverview'] }
        const { deps, calls } = makeDeps(undefined, stored)
        const result = await getRoute(deps, '/dashboard/preferences/get').handler(
            makeContext('{}', '/dashboard/preferences/get', 'Bearer token-1'),
        )
        expect(result.status).toBe(200)
        expect(result.payload.result).toEqual(stored)
        expect(calls).toEqual([
            {
                fn: 'tenant_usermeta_get',
                args: { p_tenant_id: 1, p_cloudbase_uid: 'u1', p_meta_key: DASHBOARD_META_KEY },
            },
        ])
    })

    it('无偏好记录时返回空配置', async () => {
        const { deps } = makeDeps(undefined, null)
        const result = await getRoute(deps, '/dashboard/preferences/get').handler(
            makeContext('{}', '/dashboard/preferences/get', 'Bearer token-1'),
        )
        expect(result.payload.result).toEqual({ order: [], hidden: [] })
    })

    it('缺少有效身份时返回 401 且不调用 RPC', async () => {
        const { deps, calls } = makeDeps(null)
        const result = await getRoute(deps, '/dashboard/preferences/get').handler(
            makeContext('{}', '/dashboard/preferences/get'),
        )
        expect(result.status).toBe(401)
        expect(result.payload.code).toBe('UNAUTHORIZED')
        expect(calls).toHaveLength(0)
    })

    it('保存配置时按登录身份写入且忽略请求体中的身份字段', async () => {
        const { deps, calls } = makeDeps()
        const body = JSON.stringify({
            order: ['SecurityOverview', 'PackageUsage'],
            hidden: ['MediaOverview'],
            p_tenant_id: 999,
            p_cloudbase_uid: 'other',
        })
        const result = await getRoute(deps, '/dashboard/preferences/save').handler(
            makeContext(body, '/dashboard/preferences/save', 'Bearer token-1'),
        )
        expect(result.status).toBe(200)
        expect(result.payload.result).toEqual({
            order: ['SecurityOverview', 'PackageUsage'],
            hidden: ['MediaOverview'],
        })
        expect(calls).toEqual([
            {
                fn: 'tenant_usermeta_save',
                args: {
                    p_tenant_id: 1,
                    p_cloudbase_uid: 'u1',
                    p_meta_key: DASHBOARD_META_KEY,
                    p_meta_value: {
                        order: ['SecurityOverview', 'PackageUsage'],
                        hidden: ['MediaOverview'],
                    },
                },
            },
        ])
    })

    it('非法 order 或 hidden 参数返回 400', async () => {
        const { deps, calls } = makeDeps()
        for (const body of [
            JSON.stringify({ order: 'PackageUsage', hidden: [] }),
            JSON.stringify({ order: [''], hidden: [] }),
            JSON.stringify({ order: [], hidden: [123] }),
        ]) {
            const result = await getRoute(deps, '/dashboard/preferences/save').handler(
                makeContext(body, '/dashboard/preferences/save', 'Bearer token-1'),
            )
            expect(result.status).toBe(400)
            expect(result.payload.code).toBe('INVALID_PARAMETER')
        }
        expect(calls).toHaveLength(0)
    })

    it('RPC 异常归一为 503 且不泄露底层错误', async () => {
        const { deps } = makeDeps()
        deps.callRpc = async () => {
            throw new Error('connect ECONNREFUSED 127.0.0.1')
        }
        const result = await getRoute(deps, '/dashboard/preferences/save').handler(
            makeContext('{"order":[],"hidden":[]}', '/dashboard/preferences/save', 'Bearer token-1'),
        )
        expect(result.status).toBe(503)
        expect(result.payload.message).toBe('认证数据服务暂不可用，请稍后重试')
    })
})
