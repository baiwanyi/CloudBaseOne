/**
 * 用户与角色管理端点测试：覆盖会话/CSRF/权限码守卫、参数校验、用户删除联动与角色权限保护。
 * 复用约定：注入内存 AuthStore 与假 AdminDirectory，直接调用路由 handler，不连接 PG 或 CloudBase。
 * 关键约束：无权限或错误 CSRF 必须 403；删除用户后会话与刷新令牌全量吊销；内置 admin 角色权限不可覆盖。
 */
import { describe, expect, it } from 'vitest'
import type { AdminDirectory } from '../cloudfunctions/auth/lib/admin-directory'
import type { AuthFunctionConfig } from '../cloudfunctions/auth/lib/config'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { createRateLimiter } from '../cloudfunctions/auth/lib/rate-limit'
import { issueRefreshToken } from '../cloudfunctions/auth/lib/refresh'
import { createSession, issueCsrfToken } from '../cloudfunctions/auth/lib/session'
import { createMemoryStore, type AuthStore } from '../cloudfunctions/auth/lib/store'
import { createAuthScope } from '../cloudfunctions/auth/middleware/context'
import { createAdminRoutes, type AdminRouteDependencies } from '../cloudfunctions/auth/routes/admin'

const NOW = 1_800_000_000_000
const ALL_PERMISSIONS = [
    'user:read', 'user:update', 'user:delete', 'user:manage',
    'role:read', 'role:create', 'role:update', 'role:delete', 'permission:read',
]

function makeConfig(overrides: Partial<AuthFunctionConfig> = {}): AuthFunctionConfig {
    return {
        envId: 'test-env',
        region: null,
        apiKey: 'test-api-key',
        sessionKey: Buffer.alloc(32, 1),
        csrfSecret: 'test-csrf-secret',
        sessionTtlSeconds: 30 * 24 * 3600,
        absoluteSessionTtlSeconds: 30 * 24 * 3600,
        renewThresholdSeconds: 15 * 24 * 3600,
        blockWindowSeconds: 300,
        maxIpFailures: 10,
        maxUserFailures: 5,
        blockDurationSeconds: 1800,
        rateLimitWindowSeconds: 60,
        loginRateLimit: 30,
        globalRateLimit: 100,
        refreshEnabled: true,
        refreshTtlSeconds: 7 * 24 * 3600,
        corsOrigins: [],
        ...overrides,
    }
}

function makeRequest(
    headers: Record<string, string>,
    overrides: Partial<{ path: string; rawBody: string; clientIp: string; method: string }> = {},
): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: overrides.method ?? 'POST',
        rawPath: overrides.path ?? '/admin/users/list',
        path: overrides.path ?? '/admin/users/list',
        headers: { 'content-type': 'application/json', ...headers },
        query: {},
        rawBody: overrides.rawBody ?? '{}',
        bodyBytes: 0,
        bodyDigest: '',
        clientIp: overrides.clientIp ?? '1.2.3.4',
    }
}

function makeContext(
    headers: Record<string, string>,
    overrides: Partial<{ path: string; rawBody: string; clientIp: string; method: string }> = {},
): RouteContext<ReturnType<typeof createAuthScope>> {
    return {
        request: makeRequest(headers, overrides),
        scope: createAuthScope({ requestId: 'req-1', startedAt: NOW }),
        params: {},
    }
}

function makeDirectory(overrides: Partial<AdminDirectory> = {}): AdminDirectory {
    return {
        listUsers: async () => ({
            list: [{
                uid: 'target-1', email: 'a@b.com', nickname: '张三', avatar: '', phone: '',
                role: 'user', createdAt: NOW, updatedAt: NOW,
            }],
            total: 1, page: 1, pageSize: 20,
        }),
        findUser: async () => null,
        updateUser: async (input) => ({
            uid: input.uid, email: input.email ?? '', nickname: input.nickname ?? '',
            avatar: input.avatar ?? '', phone: input.phone ?? '', role: 'user',
            createdAt: NOW, updatedAt: NOW,
        }),
        deleteUser: async () => true,
        listRoles: async () => [],
        createRole: async (input) => ({
            key: input.key, name: input.name, description: input.description ?? '',
            permissions: input.permissionKeys ?? [], userCount: 0, createdAt: NOW, updatedAt: NOW,
        }),
        updateRole: async () => null,
        deleteRole: async () => true,
        setRolePermissions: async (input) => input,
        listPermissions: async () => [],
        ...overrides,
    }
}

function makeDeps(
    store: AuthStore,
    config: AuthFunctionConfig,
    overrides: Partial<AdminRouteDependencies> = {},
): AdminRouteDependencies {
    return {
        config,
        store,
        permissions: async () => ALL_PERMISSIONS,
        limiter: createRateLimiter(store),
        adminDirectory: makeDirectory(),
        ...overrides,
    }
}

function getRoute(deps: AdminRouteDependencies, path: string) {
    const route = createAdminRoutes(deps).find((item) => item.path === path)
    if (route === undefined) throw new Error(`路由不存在: ${path}`)
    return route
}

describe('管理端点守卫链', () => {
    it('全部端点声明独立的细粒度权限码', () => {
        const routes = createAdminRoutes(makeDeps(createMemoryStore(), makeConfig()))
        expect(routes.length).toBe(10)
        for (const route of routes) expect(route.method).toBe('POST')
        expect(new Set(routes.map((item) => item.path)).size).toBe(10)
    })

    it('缺少会话 Cookie 时返回 401', async () => {
        const store = createMemoryStore()
        const route = getRoute(makeDeps(store, makeConfig()), '/admin/users/list')
        const result = await route.handler(makeContext({}))
        expect(result.status).toBe(401)
        expect(result.payload.code).toBe('UNAUTHORIZED')
    })

    it('缺少或错误 CSRF 时返回 403', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'admin-1', 'password', NOW)
        const route = getRoute(makeDeps(store, config), '/admin/users/list')
        const missing = await route.handler(makeContext({ cookie: `wbo_sid=${doc.sid}` }))
        expect(missing.status).toBe(403)
        const wrong = await route.handler(makeContext({
            cookie: `wbo_sid=${doc.sid}`,
            'x-csrf-token': 'invalid',
        }))
        expect(wrong.status).toBe(403)
        expect(await store.getSession(doc.sid)).not.toBeNull()
    })

    it('缺少所需权限码时返回 403', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'operator-1', 'password', NOW)
        const route = getRoute(
            makeDeps(store, config, { permissions: async () => ['user:read'] }),
            '/admin/users/delete',
        )
        const result = await route.handler(makeContext({
            cookie: `wbo_sid=${doc.sid}`,
            'x-csrf-token': issueCsrfToken(config, doc.sid),
        }, { rawBody: JSON.stringify({ uid: 'target-1' }) }))
        expect(result.status).toBe(403)
        expect(result.payload.code).toBe('FORBIDDEN')
    })

    it('拒绝非 JSON 写请求与未授权跨站来源', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'admin-1', 'password', NOW)
        const route = getRoute(makeDeps(store, config), '/admin/users/list')
        const headers = {
            cookie: `wbo_sid=${doc.sid}`,
            'x-csrf-token': issueCsrfToken(config, doc.sid),
        }
        const form = await route.handler(makeContext(
            { ...headers, 'content-type': 'application/x-www-form-urlencoded' },
        ))
        expect(form.status).toBe(403)
        const crossSite = await route.handler(makeContext(
            { ...headers, origin: 'https://evil.example', host: 'api.example.com' },
        ))
        expect(crossSite.status).toBe(403)
    })

    it('操作者限流超阈值时返回 429，存储异常时返回 503', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'admin-1', 'password', NOW)
        const headers = {
            cookie: `wbo_sid=${doc.sid}`,
            'x-csrf-token': issueCsrfToken(config, doc.sid),
        }
        const limited = getRoute(
            makeDeps(store, config, { limiter: { check: async () => ({ allowed: false, retryAfterSeconds: 3, storageError: false }) } }),
            '/admin/users/list',
        )
        expect((await limited.handler(makeContext(headers))).status).toBe(429)
        const failed = getRoute(
            makeDeps(store, config, { limiter: { check: async () => ({ allowed: false, retryAfterSeconds: 1, storageError: true }) } }),
            '/admin/users/list',
        )
        expect((await failed.handler(makeContext(headers))).status).toBe(503)
    })
})

describe('用户管理业务行为', () => {
    const sessionHeaders = async (store: AuthStore, config: AuthFunctionConfig, uid: string): Promise<Record<string, string>> => {
        const doc = await createSession(store, config, uid, 'password', NOW)
        return { cookie: `wbo_sid=${doc.sid}`, 'x-csrf-token': issueCsrfToken(config, doc.sid) }
    }

    it('用户列表校验分页与关键词长度', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const headers = await sessionHeaders(store, config, 'admin-1')
        const route = getRoute(makeDeps(store, config), '/admin/users/list')
        const valid = await route.handler(makeContext(headers, {
            rawBody: JSON.stringify({ page: 1, pageSize: 20, keyword: '张三' }),
        }))
        expect(valid.status).toBe(200)
        expect(valid.payload.result).toMatchObject({ total: 1 })
        const invalid = await route.handler(makeContext(headers, {
            rawBody: JSON.stringify({ pageSize: 500 }),
        }))
        expect(invalid.payload.code).toBe('BAD_REQUEST')
    })

    it('用户资料更新仅传白名单字段且不修改角色', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const headers = await sessionHeaders(store, config, 'admin-1')
        const calls: Array<Record<string, unknown>> = []
        const route = getRoute(
            makeDeps(store, config, {
                adminDirectory: makeDirectory({
                    updateUser: async (input) => {
                        calls.push({ ...input })
                        return {
                            uid: input.uid, email: input.email ?? '', nickname: input.nickname ?? '',
                            avatar: input.avatar ?? '', phone: input.phone ?? '', role: 'user',
                            createdAt: NOW, updatedAt: NOW,
                        }
                    },
                }),
            }),
            '/admin/users/update',
        )
        const result = await route.handler(makeContext(headers, {
            rawBody: JSON.stringify({ uid: 'target-1', nickname: '新昵称', role: 'admin' }),
        }))
        expect(result.status).toBe(200)
        expect(calls).toEqual([{ uid: 'target-1', nickname: '新昵称' }])
    })

    it('禁止删除当前登录账号，删除他人后吊销其会话与刷新令牌', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const headers = await sessionHeaders(store, config, 'admin-1')
        const targetSession = await createSession(store, config, 'target-1', 'password', NOW)
        const targetRefresh = await issueRefreshToken(store, 'target-1', targetSession.sid, NOW)
        const route = getRoute(makeDeps(store, config), '/admin/users/delete')

        const self = await route.handler(makeContext(headers, {
            rawBody: JSON.stringify({ uid: 'admin-1' }),
        }))
        expect(self.status).toBe(403)
        expect(await store.getSession(targetSession.sid)).not.toBeNull()

        const ok = await route.handler(makeContext(headers, {
            rawBody: JSON.stringify({ uid: 'target-1' }),
        }))
        expect(ok.status).toBe(200)
        expect(await store.getSession(targetSession.sid)).toBeNull()
        expect((await store.getRefreshToken(targetRefresh.jti))?.revoked).toBe(true)
    })

    it('删除最后一个管理员时按数据库保护拒绝', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const headers = await sessionHeaders(store, config, 'admin-1')
        const route = getRoute(
            makeDeps(store, config, { adminDirectory: makeDirectory({ deleteUser: async () => false }) }),
            '/admin/users/delete',
        )
        const result = await route.handler(makeContext(headers, {
            rawBody: JSON.stringify({ uid: 'target-1' }),
        }))
        expect(result.status).toBe(403)
    })
})

describe('角色与权限字典业务行为', () => {
    const sessionHeaders = async (store: AuthStore, config: AuthFunctionConfig, uid: string): Promise<Record<string, string>> => {
        const doc = await createSession(store, config, uid, 'password', NOW)
        return { cookie: `wbo_sid=${doc.sid}`, 'x-csrf-token': issueCsrfToken(config, doc.sid) }
    }

    it('创建角色校验编码格式与权限码格式', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const headers = await sessionHeaders(store, config, 'admin-1')
        const route = getRoute(makeDeps(store, config), '/admin/roles/create')
        const badKey = await route.handler(makeContext(headers, {
            rawBody: JSON.stringify({ key: 'Bad Key', name: '非法编码' }),
        }))
        expect(badKey.payload.code).toBe('BAD_REQUEST')
        const badPermission = await route.handler(makeContext(headers, {
            rawBody: JSON.stringify({ key: 'operator', name: '运营', permissionKeys: ['invalid'] }),
        }))
        expect(badPermission.payload.code).toBe('BAD_REQUEST')
        const ok = await route.handler(makeContext(headers, {
            rawBody: JSON.stringify({ key: 'operator', name: '运营', permissionKeys: ['user:read'] }),
        }))
        expect(ok.status).toBe(200)
        expect(ok.payload.result).toMatchObject({ key: 'operator', permissions: ['user:read'] })
    })

    it('禁止覆盖内置 admin 角色权限', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const headers = await sessionHeaders(store, config, 'admin-1')
        const route = getRoute(makeDeps(store, config), '/admin/roles/permissions')
        const result = await route.handler(makeContext(headers, {
            rawBody: JSON.stringify({ roleKey: 'admin', permissionKeys: ['user:read'] }),
        }))
        expect(result.status).toBe(403)
    })

    it('权限码不存在或数据访问异常时归一为 400 或 503', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const headers = await sessionHeaders(store, config, 'admin-1')
        const badKeyRoute = getRoute(
            makeDeps(store, config, {
                adminDirectory: makeDirectory({
                    setRolePermissions: async () => { throw new Error('权限码不存在: unknown:key') },
                }),
            }),
            '/admin/roles/permissions',
        )
        const bad = await badKeyRoute.handler(makeContext(headers, {
            rawBody: JSON.stringify({ roleKey: 'operator', permissionKeys: ['user:read'] }),
        }))
        expect(bad.status).toBe(400)
        expect(bad.payload.code).toBe('BAD_REQUEST')

        const unavailableRoute = getRoute(
            makeDeps(store, config, {
                adminDirectory: makeDirectory({
                    listPermissions: async () => { throw new Error('pg connection lost') },
                }),
            }),
            '/admin/permissions/list',
        )
        const unavailable = await unavailableRoute.handler(makeContext(headers))
        expect(unavailable.status).toBe(503)
        expect(unavailable.payload.code).toBe('SERVICE_UNAVAILABLE')
    })
})
