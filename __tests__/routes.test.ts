/**
 * 路由级测试：覆盖改密会话联动与登出的 CSRF 校验、会话吊销与 Cookie 过期。
 * 复用约定：注入内存 AuthStore 与假依赖，直接调用路由 handler，不启 HTTP 服务。
 * 关键约束：缺失或错误 CSRF 必须 403 且不吊销会话；改密成功后全部会话失效并清 Cookie。
 */
import { describe, expect, it } from 'vitest'
import type { AuthFunctionConfig } from '../cloudfunctions/auth/lib/config'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { rememberProfile } from '../cloudfunctions/auth/lib/admin-verifier'
import { isBlocked, normalizeScopeKey, recordFailure } from '../cloudfunctions/auth/lib/lockout'
import { createRateLimiter } from '../cloudfunctions/auth/lib/rate-limit'
import { consumeRefreshToken, issueRefreshToken } from '../cloudfunctions/auth/lib/refresh'
import { createSession, issueCsrfToken, readRefreshCookie } from '../cloudfunctions/auth/lib/session'
import { createMemoryStore, type AuthStore } from '../cloudfunctions/auth/lib/store'
import { createTicketRevoker, fingerprintOf } from '../cloudfunctions/auth/lib/ticket-revoke'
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
        absoluteSessionTtlSeconds: 30 * 24 * 3600,
        renewThresholdSeconds: 15 * 24 * 3600,
        blockWindowSeconds: 300,
        maxIpFailures: 10,
        maxUserFailures: 5,
        blockDurationSeconds: 1800,
        rateLimitWindowSeconds: 60,
        loginRateLimit: 30,
        globalRateLimit: 100,
        refreshEnabled: false,
        refreshTtlSeconds: 7 * 24 * 3600,
        corsOrigins: [],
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
        headers: { 'content-type': 'application/json', ...headers },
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
        passwordChangedAt: async () => null,
        markPasswordChanged: async () => NOW,
        registerLocal: async (username: string) => ({ uid: `local-${username}` }),
        updateUserRole: async (uid: string, role: string) => ({ uid, roleKey: role }),
        limiter: createRateLimiter(store),
        revoker: createTicketRevoker(store),
        authenticateLocal: async (): Promise<null> => null,
        refreshEnabled: false,
        writeLoginLog: async () => undefined,
        writeLoginAlert: async () => undefined,
        ...overrides,
    }
}

describe('POST /auth/cloudbase/login（验签换票）', () => {
    it('缺少 Bearer 或 uid 时返回 UNAUTHORIZED', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config), '/cloudbase/login')
        const noBearer = await route.handler(
            makeContext(
                {},
                {
                    rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }),
                },
            ),
        )
        expect(noBearer.payload.code).toBe('UNAUTHORIZED')
        const noUid = await route.handler(
            makeContext(
                { authorization: 'Bearer token' },
                {
                    rawBody: JSON.stringify({ provider: 'password' }),
                },
            ),
        )
        expect(noUid.payload.code).toBe('UNAUTHORIZED')
    })

    it('验签 uid 与请求 uid 不一致时拒绝换票', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(
            makeDeps(store, config, {
                verifier: async () => 'real-uid',
            }),
            '/cloudbase/login',
        )
        const result = await route.handler(
            makeContext(
                { authorization: 'Bearer token' },
                {
                    rawBody: JSON.stringify({ uid: 'attacker-uid', provider: 'password' }),
                },
            ),
        )
        expect(result.payload.code).toBe('UNAUTHORIZED')
    })

    it('验签通过则建立会话、签发 CSRF 并下发 Cookie', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(
            makeDeps(store, config, {
                verifier: async () => 'uid-1',
            }),
            '/cloudbase/login',
        )
        const ctx = makeContext(
            { authorization: 'Bearer token' },
            {
                rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }),
            },
        )
        const result = await route.handler(ctx)
        expect(result.payload.code).toBeUndefined()
        const data = result.payload.result as { csrfToken: string }
        expect('sessionId' in data).toBe(false)
        expect(ctx.scope.sid).not.toBeNull()
        expect(await store.getSession(ctx.scope.sid as string)).not.toBeNull()
        expect(data.csrfToken.length).toBeGreaterThan(0)
        expect(ctx.scope.cookie?.value).toContain('HttpOnly')
    })

    it('来源 IP 被封禁时拒绝换票', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxIpFailures: 1 })
        const route = getRoute(
            makeDeps(store, config, {
                verifier: async () => 'uid-1',
            }),
            '/cloudbase/login',
        )
        await recordFailure(store, config, 'ip', '9.9.9.9', Date.now())
        const result = await route.handler(
            makeContext(
                { authorization: 'Bearer token' },
                { rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }), clientIp: '9.9.9.9' },
            ),
        )
        expect(result.payload.code).toBe('FORBIDDEN')
    })
})

describe('GET /auth/session（会话探测）', () => {
    it('无 Cookie 时返回 result=null', async () => {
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
        const route = getRoute(
            makeDeps(store, config, {
                permissions: async () => ['options:read'],
            }),
            '/session',
        )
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

    it('会话、CSRF 与 SDK 令牌均有效时吊销该用户全部会话并下发过期 Cookie', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const first = await createSession(store, config, 'uid-1', 'password', NOW)
        const second = await createSession(store, config, 'uid-1', 'password', NOW)
        const other = await createSession(store, config, 'uid-2', 'password', NOW)
        const route = getRoute(makeDeps(store, config, { verifier: async () => 'uid-1' }), '/password')
        const token = issueCsrfToken(config, first.sid)
        const ctx = makeContext({
            cookie: `wbo_sid=${first.sid}`,
            'x-csrf-token': token,
            authorization: 'Bearer sdk-token',
        })
        const result = await route.handler(ctx)
        expect(result.status).toBe(200)
        expect(result.payload.code).toBeUndefined()
        expect(await store.getSession(first.sid)).toBeNull()
        expect(await store.getSession(second.sid)).toBeNull()
        expect(await store.getSession(other.sid)).not.toBeNull()
        expect(ctx.scope.cookie?.value).toContain('Max-Age=0')
    })

    it('缺少 SDK 令牌时拒绝吊销会话', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const route = getRoute(makeDeps(store, config, { verifier: async () => 'uid-1' }), '/password')
        const result = await route.handler(
            makeContext({
                cookie: `wbo_sid=${doc.sid}`,
                'x-csrf-token': issueCsrfToken(config, doc.sid),
            }),
        )
        expect(result.status).toBe(401)
        expect(await store.getSession(doc.sid)).not.toBeNull()
    })

    it('网关密码变更时间晚于会话基准时通过强核验', async () => {
        const uid = 'uid-pwd-fresh'
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, uid, 'password', NOW, undefined, NOW - 1000)
        rememberProfile(uid, { email: '', nickname: '', avatar: '', passwordChangedAt: NOW })
        const marked: string[] = []
        const route = getRoute(
            makeDeps(store, config, {
                verifier: async () => uid,
                markPasswordChanged: async (target) => {
                    marked.push(target)
                    return NOW
                },
            }),
            '/password',
        )
        const result = await route.handler(
            makeContext({
                cookie: `wbo_sid=${doc.sid}`,
                'x-csrf-token': issueCsrfToken(config, doc.sid),
                authorization: 'Bearer sdk-token',
            }),
        )
        expect(result.status).toBe(200)
        expect(marked).toEqual([uid])
        expect(await store.getSession(doc.sid)).toBeNull()
    })

    it('网关密码变更时间未变化时强核验拒绝且保留会话', async () => {
        const uid = 'uid-pwd-stale'
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, uid, 'password', NOW, undefined, NOW)
        rememberProfile(uid, { email: '', nickname: '', avatar: '', passwordChangedAt: NOW })
        const route = getRoute(makeDeps(store, config, { verifier: async () => uid }), '/password')
        const result = await route.handler(
            makeContext({
                cookie: `wbo_sid=${doc.sid}`,
                'x-csrf-token': issueCsrfToken(config, doc.sid),
                authorization: 'Bearer sdk-token',
            }),
        )
        expect(result.status).toBe(401)
        expect(result.payload.code).toBe('UNAUTHORIZED')
        expect(await store.getSession(doc.sid)).not.toBeNull()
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

    it('带 Bearer 登出时撤销对应票据', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const revoker = createTicketRevoker(store)
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const token = 'header.payload.signature'
        const route = getRoute(makeDeps(store, config, { revoker }), '/logout')
        const ctx = makeContext({
            cookie: `wbo_sid=${doc.sid}`,
            'x-csrf-token': issueCsrfToken(config, doc.sid),
            authorization: `Bearer ${token}`,
        })
        await route.handler(ctx)
        expect(await revoker.isRevoked(fingerprintOf(token))).toBe(true)
    })
})

describe('POST /auth/local/login（本地密码登录）', () => {
    it('缺少用户名或密码时返回 BAD_REQUEST', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config), '/local/login')
        const result = await route.handler(makeContext({}, { rawBody: JSON.stringify({ username: 'alice' }) }))
        expect(result.payload.code).toBe('BAD_REQUEST')
    })

    it('凭证正确时建立会话并下发 Cookie', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(
            makeDeps(store, config, {
                authenticateLocal: async (): Promise<{ uid: string; nickname: string; avatar: string } | null> => ({
                    uid: 'local-uid-1',
                    nickname: '本地用户',
                    avatar: '',
                }),
            }),
            '/local/login',
        )
        const ctx = makeContext({}, { rawBody: JSON.stringify({ username: 'alice', password: 'secret' }) })
        const result = await route.handler(ctx)
        expect(result.payload.code).toBeUndefined()
        const data = result.payload.result as { csrfToken: string }
        expect('sessionId' in data).toBe(false)
        expect((await store.getSession(ctx.scope.sid as string))?.uid).toBe('local-uid-1')
        expect(ctx.scope.cookie?.value).toContain('HttpOnly')
    })

    it('凭证错误时返回 401 且累计 IP 失败次数', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config), '/local/login')
        const result = await route.handler(
            makeContext(
                {},
                {
                    rawBody: JSON.stringify({ username: 'alice', password: 'wrong' }),
                    clientIp: '3.3.3.3',
                },
            ),
        )
        expect(result.status).toBe(401)
        expect(result.payload.code).toBe('UNAUTHORIZED')
        expect(await isBlocked(store, 'ip', '3.3.3.3', NOW)).toBe(false)
    })
})

describe('POST /auth/refresh（令牌刷新）', () => {
    it('未开启时返回 404', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config), '/refresh')
        const result = await route.handler(makeContext({ cookie: 'wbo_refresh=token' }))
        expect(result.status).toBe(404)
        expect(result.payload.code).toBe('NOT_FOUND')
    })

    it('缺少刷新 Cookie 时返回 401', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config, { refreshEnabled: true }), '/refresh')
        const result = await route.handler(makeContext({ 'content-type': 'application/json' }))
        expect(result.status).toBe(401)
        expect(result.payload.code).toBe('UNAUTHORIZED')
    })

    it('有效刷新 Cookie 轮换出新会话、撤销旧会话与新刷新 Cookie', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const oldSession = await createSession(store, config, 'uid-1', 'password', NOW)
        const issued = await issueRefreshToken(
            store,
            'uid-1',
            oldSession.sid,
            NOW,
            config.refreshTtlSeconds,
            undefined,
            NOW + 100_000,
        )
        const route = getRoute(
            makeDeps(store, config, {
                refreshEnabled: true,
                permissions: async () => ['options:read'],
            }),
            '/refresh',
        )
        const ctx = makeContext({
            cookie: `wbo_refresh=${issued.token}`,
            'content-type': 'application/json',
        })
        const result = await route.handler(ctx)
        expect(result.payload.code).toBeUndefined()
        expect(result.payload.result).toMatchObject({ csrfToken: expect.any(String) })
        expect(await store.getSession(oldSession.sid)).toBeNull()
        expect(ctx.scope.cookie?.value).toContain('wbo_sid=')
        expect(ctx.scope.refreshCookie?.value).toContain('wbo_refresh=')
        const newToken = readRefreshCookie(ctx.scope.refreshCookie?.value)
        expect(newToken).not.toBeNull()
        expect(newToken).not.toBe(issued.token)
        const secondUse = await route.handler(
            makeContext({
                cookie: `wbo_refresh=${issued.token}`,
                'content-type': 'application/json',
            }),
        )
        expect(secondUse.status).toBe(401)
        expect(await consumeRefreshToken(store, newToken as string, NOW + 1)).toBeNull()
    })

    it('跨站来源不在白名单时拒绝刷新', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const issued = await issueRefreshToken(store, 'uid-1', 'sid-old', NOW)
        const route = getRoute(makeDeps(store, config, { refreshEnabled: true }), '/refresh')
        const result = await route.handler(
            makeContext({
                cookie: `wbo_refresh=${issued.token}`,
                'content-type': 'application/json',
                origin: 'https://evil.example',
                host: 'api.example.com',
            }),
        )
        expect(result.status).toBe(403)
        expect(result.payload.code).toBe('FORBIDDEN')
    })
})

describe('双 Cookie 下发', () => {
    it('换票开启刷新时同时下发会话与刷新 Cookie', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(
            makeDeps(store, config, {
                refreshEnabled: true,
                verifier: async () => 'uid-1',
            }),
            '/cloudbase/login',
        )
        const ctx = makeContext(
            { authorization: 'Bearer token' },
            {
                rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }),
            },
        )
        await route.handler(ctx)
        expect(ctx.scope.cookie?.value).toContain('wbo_sid=')
        expect(ctx.scope.refreshCookie?.value).toContain('wbo_refresh=')
        expect(ctx.scope.refreshCookie?.value).toContain('HttpOnly')
    })

    it('登出时同时下发过期会话与刷新 Cookie', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const issued = await issueRefreshToken(store, 'uid-1', doc.sid, NOW)
        const route = getRoute(makeDeps(store, config, { refreshEnabled: true }), '/logout')
        const ctx = makeContext({
            cookie: `wbo_sid=${doc.sid}; wbo_refresh=${issued.token}`,
            'x-csrf-token': issueCsrfToken(config, doc.sid),
        })
        await route.handler(ctx)
        expect(ctx.scope.cookie?.value).toContain('Max-Age=0')
        expect(ctx.scope.refreshCookie?.value).toContain('wbo_refresh=')
        expect(ctx.scope.refreshCookie?.value).toContain('Max-Age=0')
        expect(await consumeRefreshToken(store, issued.token, NOW + 1)).toBeNull()
    })
})

describe('限流闸门', () => {
    it('换票端点超过阈值时返回 429 与 RATE_LIMITED', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ loginRateLimit: 1 })
        const route = getRoute(
            makeDeps(store, config, {
                verifier: async () => 'uid-1',
            }),
            '/cloudbase/login',
        )
        const ctx = { authorization: 'Bearer token' }
        const body = JSON.stringify({ uid: 'uid-1', provider: 'password' })
        expect((await route.handler(makeContext(ctx, { rawBody: body }))).payload.code).toBeUndefined()
        const blocked = await route.handler(makeContext(ctx, { rawBody: body }))
        expect(blocked.status).toBe(429)
        expect(blocked.payload.code).toBe('RATE_LIMITED')
    })

    it('限流按来源 IP 维度隔离', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ loginRateLimit: 1 })
        const route = getRoute(
            makeDeps(store, config, {
                verifier: async () => 'uid-1',
            }),
            '/cloudbase/login',
        )
        const body = JSON.stringify({ uid: 'uid-1', provider: 'password' })
        await route.handler(makeContext({ authorization: 'Bearer token' }, { rawBody: body, clientIp: '1.1.1.1' }))
        const other = await route.handler(
            makeContext({ authorization: 'Bearer token' }, { rawBody: body, clientIp: '2.2.2.2' }),
        )
        expect(other.payload.code).toBeUndefined()
    })

    it('限流存储异常时返回 503 与 SERVICE_UNAVAILABLE', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(
            makeDeps(store, config, {
                limiter: { check: async () => ({ allowed: false, retryAfterSeconds: 1, storageError: true }) },
            }),
            '/cloudbase/login',
        )
        const result = await route.handler(
            makeContext(
                { authorization: 'Bearer token' },
                {
                    rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }),
                },
            ),
        )
        expect(result.status).toBe(503)
        expect(result.payload.code).toBe('SERVICE_UNAVAILABLE')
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
            const result = await route.handler(
                makeContext(
                    {},
                    {
                        rawBody: JSON.stringify({ username: `victim-${attempt}` }),
                        clientIp: '9.8.7.6',
                    },
                ),
            )
            expect(result.status).toBe(200)
            expect(result.payload.result).toEqual({ ok: true })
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

describe('认证加固边界', () => {
    it('来源 IP 不可识别时 fail-closed 返回 503', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config, { verifier: async () => 'uid-1' }), '/cloudbase/login')
        const ctx = makeContext(
            { authorization: 'Bearer token' },
            {
                rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }),
            },
        )
        ctx.request.clientIp = null
        const result = await route.handler(ctx)
        expect(result.status).toBe(503)
        expect(result.payload.code).toBe('SERVICE_UNAVAILABLE')
    })

    it('刷新端点拒绝非 JSON 表单请求', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const issued = await issueRefreshToken(store, 'uid-1', 'sid-old', NOW)
        const route = getRoute(makeDeps(store, config, { refreshEnabled: true }), '/refresh')
        const result = await route.handler(
            makeContext({
                cookie: `wbo_refresh=${issued.token}`,
                'content-type': 'application/x-www-form-urlencoded',
            }),
        )
        expect(result.status).toBe(403)
        expect(result.payload.code).toBe('FORBIDDEN')
    })

    it('登出时吊销同家族全部刷新令牌', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const current = await issueRefreshToken(store, 'uid-1', doc.sid, NOW, config.refreshTtlSeconds, 'family-1')
        const historical = await issueRefreshToken(store, 'uid-1', 'sid-old', NOW, config.refreshTtlSeconds, 'family-1')
        const route = getRoute(makeDeps(store, config, { refreshEnabled: true }), '/logout')
        await route.handler(
            makeContext({
                cookie: `wbo_sid=${doc.sid}; wbo_refresh=${current.token}`,
                'x-csrf-token': issueCsrfToken(config, doc.sid),
            }),
        )
        expect(await consumeRefreshToken(store, current.token, NOW + 1)).toBeNull()
        expect(await consumeRefreshToken(store, historical.token, NOW + 1)).toBeNull()
    })

    it('全局限流对所有端点生效', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ globalRateLimit: 1 })
        const route = getRoute(makeDeps(store, config), '/session')
        const first = await route.handler(makeContext({}))
        expect(first.status).toBe(200)
        const second = await route.handler(makeContext({}))
        expect(second.status).toBe(429)
        expect(second.payload.code).toBe('RATE_LIMITED')
    })

    it('改密联动端点按 uid 限流，防止高频伪造踢出', async () => {
        const uid = 'uid-pwd-limit'
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config, { verifier: async () => uid }), '/password')
        const requestWithFreshSession = async (): Promise<{ status: number; code?: string }> => {
            const doc = await createSession(store, config, uid, 'password', NOW)
            const result = await route.handler(
                makeContext({
                    cookie: `wbo_sid=${doc.sid}`,
                    'x-csrf-token': issueCsrfToken(config, doc.sid),
                    authorization: 'Bearer sdk-token',
                }),
            )
            return {
                status: result.status,
                code: typeof result.payload.code === 'string' ? result.payload.code : undefined,
            }
        }
        for (let attempt = 0; attempt < 5; attempt += 1) {
            expect((await requestWithFreshSession()).status).toBe(200)
        }
        const limited = await requestWithFreshSession()
        expect(limited.status).toBe(429)
        expect(limited.code).toBe('RATE_LIMITED')
    })
})

describe('登录日志与告警埋点', () => {
    it('失败上报写入失败日志，达到阈值时写入 IP 告警', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxIpFailures: 1 })
        const logs: Array<{ status: string; username: string | null; failureReason: string | null }> = []
        const alerts: string[] = []
        const route = getRoute(
            makeDeps(store, config, {
                writeLoginLog: async (_requestId, input) => {
                    logs.push({ status: input.status, username: input.username, failureReason: input.failureReason })
                },
                writeLoginAlert: async (input) => {
                    alerts.push(input.reason)
                },
            }),
            '/login/failure',
        )

        const result = await route.handler(
            makeContext(
                {},
                {
                    rawBody: JSON.stringify({ username: '13800138000', provider: 'password' }),
                },
            ),
        )
        expect(result.payload.code).toBe('FORBIDDEN')
        expect(logs).toEqual([{ status: 'failure', username: '13800138000', failureReason: 'ip_blocked' }])
        expect(alerts).toEqual(['ip_blocked'])
    })

    it('换票成功写入成功日志并携带设备指纹', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const logs: Array<{ status: string; uid: string | null; deviceFingerprint: string | null }> = []
        const route = getRoute(
            makeDeps(store, config, {
                verifier: async () => 'uid-1',
                writeLoginLog: async (_requestId, input) => {
                    logs.push({ status: input.status, uid: input.uid, deviceFingerprint: input.deviceFingerprint })
                },
            }),
            '/cloudbase/login',
        )

        const result = await route.handler(
            makeContext(
                { authorization: 'Bearer token' },
                {
                    rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password', deviceFingerprint: 'fp-1' }),
                },
            ),
        )
        expect(result.status).toBe(200)
        expect(logs).toEqual([{ status: 'success', uid: 'uid-1', deviceFingerprint: 'fp-1' }])
    })
})

describe('认证加固新增：写端点来源校验、单端顶号与账号封禁', () => {
    it('登录端点拒绝非 JSON 表单请求', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config, { verifier: async () => 'uid-1' }), '/cloudbase/login')
        const result = await route.handler(
            makeContext(
                {
                    authorization: 'Bearer token',
                    'content-type': 'application/x-www-form-urlencoded',
                },
                { rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }) },
            ),
        )
        expect(result.status).toBe(403)
        expect(result.payload.code).toBe('FORBIDDEN')
    })

    it('登录端点拒绝未在白名单的跨站 Origin', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config, { verifier: async () => 'uid-1' }), '/cloudbase/login')
        const result = await route.handler(
            makeContext(
                {
                    authorization: 'Bearer token',
                    origin: 'https://evil.example',
                    host: 'api.example.com',
                },
                { rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }) },
            ),
        )
        expect(result.status).toBe(403)
        expect(result.payload.code).toBe('FORBIDDEN')
    })

    it('登录方式不在白名单时返回 BAD_REQUEST', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config, { verifier: async () => 'uid-1' }), '/cloudbase/login')
        const result = await route.handler(
            makeContext(
                { authorization: 'Bearer token' },
                {
                    rawBody: JSON.stringify({ uid: 'uid-1', provider: 'unknown-provider' }),
                },
            ),
        )
        expect(result.payload.code).toBe('BAD_REQUEST')
    })

    it('换票成功后吊销该用户旧会话（单端顶号），不影响其他用户', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const old = await createSession(store, config, 'uid-1', 'password', NOW)
        const other = await createSession(store, config, 'uid-2', 'password', NOW)
        const route = getRoute(makeDeps(store, config, { verifier: async () => 'uid-1' }), '/cloudbase/login')
        const result = await route.handler(
            makeContext(
                { authorization: 'Bearer token' },
                {
                    rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }),
                },
            ),
        )
        expect(result.payload.code).toBeUndefined()
        expect(await store.getSession(old.sid)).toBeNull()
        expect(await store.getSession(other.sid)).not.toBeNull()
    })

    it('本地登录失败同时累计 IP 与账号维度，达阈值后标记账号封禁', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxUserFailures: 2, maxIpFailures: 99 })
        const route = getRoute(makeDeps(store, config), '/local/login')
        const body = JSON.stringify({ username: 'alice', password: 'wrong' })
        await route.handler(makeContext({}, { rawBody: body, clientIp: '1.1.1.1' }))
        expect(await isBlocked(store, 'username', 'alice', Date.now())).toBe(false)
        await route.handler(makeContext({}, { rawBody: body, clientIp: '2.2.2.2' }))
        expect(await isBlocked(store, 'username', 'alice', Date.now())).toBe(true)
    })

    it('本地用户名封禁不影响平台账号换票，且换票成功不清除该用户名封禁', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxUserFailures: 1 })
        await recordFailure(store, config, 'username', 'alice', NOW)
        const route = getRoute(makeDeps(store, config, { verifier: async () => 'uid-1' }), '/cloudbase/login')
        const result = await route.handler(
            makeContext(
                { authorization: 'Bearer token' },
                {
                    rawBody: JSON.stringify({ uid: 'uid-1', provider: 'password' }),
                    clientIp: '4.4.4.4',
                },
            ),
        )
        expect(result.payload.code).toBeUndefined()
        expect(await isBlocked(store, 'username', 'alice', Date.now())).toBe(true)
    })

    it('本地登录成功清除该账号失败计数', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxUserFailures: 5 })
        const failRoute = getRoute(makeDeps(store, config), '/local/login')
        await failRoute.handler(
            makeContext(
                {},
                {
                    rawBody: JSON.stringify({ username: 'bob', password: 'wrong' }),
                    clientIp: '3.3.3.3',
                },
            ),
        )
        expect(await store.getBlock('username', normalizeScopeKey('bob'))).not.toBeNull()
        const okRoute = getRoute(
            makeDeps(store, config, {
                authenticateLocal: async (): Promise<{ uid: string; nickname: string; avatar: string } | null> => ({
                    uid: 'local-bob',
                    nickname: 'bob',
                    avatar: '',
                }),
            }),
            '/local/login',
        )
        const result = await okRoute.handler(
            makeContext(
                {},
                {
                    rawBody: JSON.stringify({ username: 'bob', password: 'right' }),
                    clientIp: '3.3.3.3',
                },
            ),
        )
        expect(result.payload.code).toBeUndefined()
        expect(await store.getBlock('username', normalizeScopeKey('bob'))).toBeNull()
    })

    it('已封禁的 IP 再次上报失败不会延长封禁时间', async () => {
        const store = createMemoryStore()
        const config = makeConfig({ maxIpFailures: 1 })
        const route = getRoute(makeDeps(store, config), '/login/failure')
        const body = JSON.stringify({ username: 'attacker' })
        const first = await route.handler(makeContext({}, { rawBody: body, clientIp: '5.6.7.8' }))
        expect(first.payload.code).toBe('FORBIDDEN')
        const before = await store.getBlock('ip', normalizeScopeKey('5.6.7.8'))
        const second = await route.handler(makeContext({}, { rawBody: body, clientIp: '5.6.7.8' }))
        expect(second.payload.code).toBe('FORBIDDEN')
        const after = await store.getBlock('ip', normalizeScopeKey('5.6.7.8'))
        expect(after?.lockedUntil).toBe(before?.lockedUntil)
    })

    it('伪造 jti 的刷新令牌不会吊销合法刷新家族', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const issued = await issueRefreshToken(
            store,
            'uid-1',
            doc.sid,
            NOW,
            config.refreshTtlSeconds,
            undefined,
            NOW + 100_000,
        )
        const route = getRoute(makeDeps(store, config, { refreshEnabled: true }), '/refresh')
        const forged = `${issued.jti}.${'0'.repeat(64)}`
        const result = await route.handler(makeContext({ cookie: `wbo_refresh=${forged}` }))
        expect(result.status).toBe(401)
        expect(await consumeRefreshToken(store, issued.token, Date.now())).not.toBeNull()
    })

    it('改密联动成功后撤销当前 Bearer 指纹', async () => {
        const uid = 'uid-pwd-fingerprint'
        const store = createMemoryStore()
        const config = makeConfig()
        const revoker = createTicketRevoker(store)
        const doc = await createSession(store, config, uid, 'password', NOW)
        const route = getRoute(makeDeps(store, config, { verifier: async () => uid, revoker }), '/password')
        const result = await route.handler(
            makeContext({
                cookie: `wbo_sid=${doc.sid}`,
                'x-csrf-token': issueCsrfToken(config, doc.sid),
                authorization: 'Bearer sdk-token',
            }),
        )
        expect(result.status).toBe(200)
        expect(await revoker.isRevoked(fingerprintOf('sdk-token'))).toBe(true)
    })
})

describe('自助注册与角色分配', () => {
    it('本地注册成功返回 uid 与用户名，不建立会话', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config), '/local/register')
        const ctx = makeContext({}, { rawBody: JSON.stringify({ username: 'alice', password: 'secret-password' }) })
        const result = await route.handler(ctx)
        expect(result.payload.code).toBeUndefined()
        expect(result.payload.result).toEqual({ uid: 'local-alice', username: 'alice' })
        expect(ctx.scope.sid).toBeNull()
    })

    it('本地注册拒绝非法用户名与过短密码', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config), '/local/register')
        const badName = await route.handler(
            makeContext(
                {},
                {
                    rawBody: JSON.stringify({ username: 'a..b', password: 'secret-password' }),
                },
            ),
        )
        expect(badName.payload.code).toBe('BAD_REQUEST')
        const badPassword = await route.handler(
            makeContext(
                {},
                {
                    rawBody: JSON.stringify({ username: 'alice', password: 'short' }),
                },
            ),
        )
        expect(badPassword.payload.code).toBe('BAD_REQUEST')
    })

    it('角色分配要求登录会话、CSRF 与 user:manage 权限', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'operator-1', 'password', NOW)
        const route = getRoute(makeDeps(store, config, { permissions: async () => ['options:read'] }), '/admin/role')
        const noSession = await route.handler(
            makeContext(
                {},
                {
                    rawBody: JSON.stringify({ uid: 'target-1', role: 'admin' }),
                },
            ),
        )
        expect(noSession.status).toBe(401)
        const noPermission = await route.handler(
            makeContext(
                {
                    cookie: `wbo_sid=${doc.sid}`,
                    'x-csrf-token': issueCsrfToken(config, doc.sid),
                },
                { rawBody: JSON.stringify({ uid: 'target-1', role: 'admin' }) },
            ),
        )
        expect(noPermission.status).toBe(403)
    })

    it('角色分配禁止修改自身角色，且成功时调用目录更新', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'operator-1', 'password', NOW)
        const updated: Array<{ uid: string; role: string }> = []
        const route = getRoute(
            makeDeps(store, config, {
                permissions: async () => ['user:manage'],
                updateUserRole: async (uid, role) => {
                    updated.push({ uid, role })
                    return { uid, roleKey: role }
                },
            }),
            '/admin/role',
        )
        const headers = {
            cookie: `wbo_sid=${doc.sid}`,
            'x-csrf-token': issueCsrfToken(config, doc.sid),
        }
        const self = await route.handler(
            makeContext(headers, {
                rawBody: JSON.stringify({ uid: 'operator-1', role: 'user' }),
            }),
        )
        expect(self.status).toBe(403)
        expect(updated).toHaveLength(0)
        const ok = await route.handler(
            makeContext(headers, {
                rawBody: JSON.stringify({ uid: 'target-1', role: 'admin' }),
            }),
        )
        expect(ok.payload.code).toBeUndefined()
        expect(ok.payload.result).toEqual({ uid: 'target-1', role: 'admin' })
        expect(updated).toEqual([{ uid: 'target-1', role: 'admin' }])
    })
})
