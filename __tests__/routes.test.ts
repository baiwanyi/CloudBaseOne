/**
 * 路由级测试：覆盖改密会话联动与登出的 CSRF 校验、会话吊销与 Cookie 过期。
 * 复用约定：注入内存 AuthStore 与假依赖，直接调用路由 handler，不启 HTTP 服务。
 * 关键约束：缺失或错误 CSRF 必须 403 且不吊销会话；改密成功后全部会话失效并清 Cookie。
 */
import { describe, expect, it } from 'vitest'
import type { AuthFunctionConfig } from '../cloudfunctions/auth/lib/config'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { isBlocked, recordFailure } from '../cloudfunctions/auth/lib/lockout'
import { createSession, issueCsrfToken } from '../cloudfunctions/auth/lib/session'
import { createMemoryStore, type AuthStore } from '../cloudfunctions/auth/lib/store'
import { createAuthScope } from '../cloudfunctions/auth/middleware/context'
import { createAuthRoutes, type AuthDependencies } from '../cloudfunctions/auth/routes'

const NOW = 1_800_000_000_000

function makeConfig(overrides: Partial<AuthFunctionConfig> = {}): AuthFunctionConfig {
    return {
        envId: 'test-env',
        region: null,
        apiKey: 'test-api-key',
        sessionKey: Buffer.alloc(32, 1),
        csrfSecret: 'test-csrf-secret',
        sessionTtlSeconds: 30 * 24 * 3600,
        renewThresholdSeconds: 15 * 24 * 3600,
        blockWindowSeconds: 300,
        maxIpFailures: 10,
        maxUserFailures: 5,
        blockDurationSeconds: 1800,
        ...overrides,
    }
}

function makeRequest(
    headers: Record<string, string>,
    overrides: Partial<{ path: string; rawBody: string; clientIp: string }> = {},
): CloudFunctionRequest {
    const path = overrides.path ?? '/password'
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: path,
        path,
        headers,
        query: {},
        rawBody: overrides.rawBody ?? '',
        bodyBytes: 0,
        bodyDigest: '',
        clientIp: overrides.clientIp ?? '1.2.3.4',
    }
}

function makeContext(
    headers: Record<string, string>,
    overrides: Partial<{ path: string; rawBody: string; clientIp: string }> = {},
): RouteContext<ReturnType<typeof createAuthScope>> {
    return {
        request: makeRequest(headers, overrides),
        scope: createAuthScope({ requestId: 'req-1', startedAt: NOW }),
        params: {},
    }
}

function getRoute(deps: AuthDependencies, path: string) {
    const route = createAuthRoutes(deps).find((item) => item.path === path)
    if (route === undefined) throw new Error(`路由不存在: ${path}`)
    return route
}

function makeDeps(
    store: AuthStore,
    config: AuthFunctionConfig,
    overrides: Partial<AuthDependencies> = {},
): AuthDependencies {
    return {
        config,
        store,
        verifier: async (): Promise<string | null> => null,
        profile: async () => ({ nickname: '', avatar: '', role: 'user' }),
        permissions: async () => [],
        ensureUser: async () => undefined,
        ...overrides,
    }
}

describe('POST /auth/cloudbase/login（验签换票）', () => {
    it('缺少 Bearer 或 uid 时返回 UNAUTHORIZED', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config), '/cloudbase/login')
        const noBearer = await route.handler(makeContext({}, {
            rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }),
        }))
        expect(noBearer.payload.code).toBe('UNAUTHORIZED')
        const noUid = await route.handler(makeContext({ authorization: 'Bearer token' }, {
            rawBody: JSON.stringify({ provider: 'password' }),
        }))
        expect(noUid.payload.code).toBe('UNAUTHORIZED')
    })

    it('验签 uid 与请求 uid 不一致时拒绝换票', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config, {
            verifier: async () => 'real-uid',
        }), '/cloudbase/login')
        const result = await route.handler(makeContext({ authorization: 'Bearer token' }, {
            rawBody: JSON.stringify({ uid: 'attacker-uid', provider: 'password' }),
        }))
        expect(result.payload.code).toBe('UNAUTHORIZED')
    })

    it('验签通过则建立会话、签发 CSRF 并下发 Cookie', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config, {
            verifier: async () => 'uid-1',
        }), '/cloudbase/login')
        const ctx = makeContext({ authorization: 'Bearer token' }, {
            rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }),
        })
        const result = await route.handler(ctx)
        expect(result.payload.code).toBeUndefined()
        const data = result.payload.result as { sessionId: string; csrfToken: string }
        expect(await store.getSession(data.sessionId)).not.toBeNull()
        expect(data.csrfToken.length).toBeGreaterThan(0)
        expect(ctx.scope.cookie?.value).toContain('HttpOnly')
    })

    it('来源 IP 被封禁时拒绝换票', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxIpFailures: 1 })
        const route = getRoute(makeDeps(store, config, {
            verifier: async () => 'uid-1',
        }), '/cloudbase/login')
        await recordFailure(store, config, 'ip', '9.9.9.9', Date.now())
        const result = await route.handler(makeContext(
            { authorization: 'Bearer token' },
            { rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }), clientIp: '9.9.9.9' },
        ))
        expect(result.payload.code).toBe('FORBIDDEN')
    })
})

describe('GET /auth/session（会话探测）', () => {
    it('无 Cookie 时返回 data=null', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config), '/session')
        const result = await route.handler(makeContext({}))
        expect(result.payload.code).toBeUndefined()
        expect(result.payload.result).toBeNull()
    })

    it('有效 Cookie 返回已认证状态与权限', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const route = getRoute(makeDeps(store, config, {
            permissions: async () => ['options:read'],
        }), '/session')
        const result = await route.handler(makeContext({ cookie: `wbo_sid=${doc.sid}` }))
        expect(result.payload.code).toBeUndefined()
        const state = result.payload.result as { authenticated: boolean; uid: string; permissions: string[] }
        expect(state.authenticated).toBe(true)
        expect(state.uid).toBe('uid-1')
        expect(state.permissions).toContain('options:read')
    })

    it('已吊销会话按未认证处理', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        await store.revokeSession(doc.sid)
        const route = getRoute(makeDeps(store, config), '/session')
        const result = await route.handler(makeContext({ cookie: `wbo_sid=${doc.sid}` }))
        expect(result.payload.result).toBeNull()
    })
})

describe('POST /auth/password（改密会话联动）', () => {
    it('无会话 Cookie 时返回 401', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config), '/password')
        const result = await route.handler(makeContext({}))
        expect(result.status).toBe(401)
        expect(result.payload.code).toBe('UNAUTHORIZED')
    })

    it('有会话但缺失 CSRF 时返回 403 且会话保留', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const route = getRoute(makeDeps(store, config), '/password')
        const ctx = makeContext({ cookie: `wbo_sid=${doc.sid}` })
        const result = await route.handler(ctx)
        expect(result.status).toBe(403)
        expect(result.payload.code).toBe('FORBIDDEN')
        expect(await store.getSession(doc.sid)).not.toBeNull()
    })

    it('会话与 CSRF 均有效时吊销该用户全部会话并下发过期 Cookie', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const first = await createSession(store, config, 'uid-1', 'password', NOW)
        const second = await createSession(store, config, 'uid-1', 'password', NOW)
        const other = await createSession(store, config, 'uid-2', 'password', NOW)
        const route = getRoute(makeDeps(store, config), '/password')
        const token = issueCsrfToken(config, first.sid)
        const ctx = makeContext({ cookie: `wbo_sid=${first.sid}`, 'x-csrf-token': token })
        const result = await route.handler(ctx)
        expect(result.status).toBe(200)
        expect(result.payload.code).toBeUndefined()
        expect(await store.getSession(first.sid)).toBeNull()
        expect(await store.getSession(second.sid)).toBeNull()
        expect(await store.getSession(other.sid)).not.toBeNull()
        expect(ctx.scope.cookie?.value).toContain('Max-Age=0')
    })
})

describe('POST /auth/logout（CSRF 校验后登出）', () => {
    it('缺失 CSRF 时返回 403 且不吊销会话', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const route = getRoute(makeDeps(store, config), '/logout')
        const result = await route.handler(makeContext({ cookie: `wbo_sid=${doc.sid}` }))
        expect(result.status).toBe(403)
        expect(await store.getSession(doc.sid)).not.toBeNull()
    })

    it('带有效 CSRF 时吊销会话并清 Cookie', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const route = getRoute(makeDeps(store, config), '/logout')
        const ctx = makeContext({
            cookie: `wbo_sid=${doc.sid}`,
            'x-csrf-token': issueCsrfToken(config, doc.sid),
        })
        const result = await route.handler(ctx)
        expect(result.status).toBe(200)
        expect(await store.getSession(doc.sid)).toBeNull()
        expect(ctx.scope.cookie?.value).toContain('Max-Age=0')
    })
})

describe('POST /auth/login/failure（失败上报仅按 IP 封禁）', () => {
    it('缺少 username 返回 BAD_REQUEST 业务码', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config), '/login/failure')
        const result = await route.handler(makeContext({}, { rawBody: JSON.stringify({}) }))
        expect(result.payload.code).toBe('BAD_REQUEST')
    })

    it('伪造不同 username 反复上报不会封禁任意账号，仅累计到来源 IP', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxIpFailures: 100, maxUserFailures: 1 })
        const route = getRoute(makeDeps(store, config), '/login/failure')
        for (let attempt = 0; attempt < 3; attempt += 1) {
            const result = await route.handler(makeContext({}, {
                rawBody: JSON.stringify({ username: `victim-${attempt}` }),
                clientIp: '9.8.7.6',
            }))
            expect(result.status).toBe(200)
        }
        expect(await isBlocked(store, 'username', 'victim-0', NOW)).toBe(false)
        expect(await isBlocked(store, 'username', 'victim-1', NOW)).toBe(false)
        expect(await isBlocked(store, 'ip', '9.8.7.6', NOW)).toBe(false)
    })

    it('同一来源 IP 达阈值后被封禁', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxIpFailures: 2, maxUserFailures: 1 })
        const route = getRoute(makeDeps(store, config), '/login/failure')
        const body = JSON.stringify({ username: 'attacker' })
        await route.handler(makeContext({}, { rawBody: body, clientIp: '5.6.7.8' }))
        const result = await route.handler(makeContext({}, { rawBody: body, clientIp: '5.6.7.8' }))
        expect(result.payload.code).toBe('FORBIDDEN')
        expect(await isBlocked(store, 'ip', '5.6.7.8', Date.now())).toBe(true)
    })
})
