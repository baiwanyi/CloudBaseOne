/**
 * 路由级测试：覆盖改密会话联动与登出的 CSRF 校验、会话吊销与 Cookie 过期。
 * 复用约定：注入内存 AuthStore 与假依赖，直接调用路由 handler，不启 HTTP 服务。
 * 关键约束：缺失或错误 CSRF 必须 403 且不吊销会话；改密成功后全部会话失效并清 Cookie。
 */
import { describe, expect, it } from 'vitest'
import { ApiCode } from '@packages/contracts'
import { createSession, issueCsrfToken } from './lib/session'
import { createMemoryStore, type AuthStore } from './lib/store'
import { createAuthScope } from './middleware/context'
import { createAuthRoutes, type AuthDependencies } from './routes'
import type { AuthFunctionConfig } from './lib/config'
import type { RouteContext } from 'cloudbaseone/runtime/core'
import type { CloudFunctionRequest } from 'cloudbaseone/runtime/middleware'

const NOW = 1_800_000_000_000

function makeConfig(): AuthFunctionConfig {
    return {
        envId: 'test-env',
        region: null,
        apiKey: null,
        pgDsn: 'postgres://test',
        pgSslCa: null,
        sessionKey: Buffer.alloc(32, 1),
        csrfSecret: 'test-csrf-secret',
        sessionTtlSeconds: 30 * 24 * 3600,
        renewThresholdSeconds: 15 * 24 * 3600,
        blockWindowSeconds: 300,
        maxIpFailures: 10,
        maxUserFailures: 5,
        blockDurationSeconds: 1800,
    }
}

function makeRequest(headers: Record<string, string>): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/auth/password',
        path: '/auth/password',
        headers,
        query: {},
        rawBody: '',
        bodyBytes: 0,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

function makeContext(headers: Record<string, string>): RouteContext<ReturnType<typeof createAuthScope>> {
    return {
        request: makeRequest(headers),
        scope: createAuthScope({ requestId: 'req-1', startedAt: NOW }),
        params: {},
    }
}

function getRoute(deps: AuthDependencies, path: string) {
    const route = createAuthRoutes(deps).find((item) => item.path === path)
    if (route === undefined) throw new Error(`路由不存在: ${path}`)
    return route
}

function makeDeps(store: AuthStore, config: AuthFunctionConfig): AuthDependencies {
    return {
        config,
        store,
        verifier: async (): Promise<string | null> => null,
        profile: async () => ({ nickname: '', avatar: '', role: 'user' }),
        permissions: async () => [],
        ensureUser: async () => undefined,
    }
}

describe('POST /auth/password（改密会话联动）', () => {
    it('无会话 Cookie 时返回 401', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const route = getRoute(makeDeps(store, config), '/auth/password')
        const result = await route.handler(makeContext({}))
        expect(result.status).toBe(401)
        expect(result.payload.code).toBe(ApiCode.UNAUTHORIZED)
    })

    it('有会话但缺失 CSRF 时返回 403 且会话保留', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const route = getRoute(makeDeps(store, config), '/auth/password')
        const ctx = makeContext({ cookie: `wbo_sid=${doc.sid}` })
        const result = await route.handler(ctx)
        expect(result.status).toBe(403)
        expect(result.payload.code).toBe(ApiCode.FORBIDDEN)
        expect(await store.getSession(doc.sid)).not.toBeNull()
    })

    it('会话与 CSRF 均有效时吊销该用户全部会话并下发过期 Cookie', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const first = await createSession(store, config, 'uid-1', 'password', NOW)
        const second = await createSession(store, config, 'uid-1', 'password', NOW)
        const other = await createSession(store, config, 'uid-2', 'password', NOW)
        const route = getRoute(makeDeps(store, config), '/auth/password')
        const token = issueCsrfToken(config, first.sid)
        const ctx = makeContext({ cookie: `wbo_sid=${first.sid}`, 'x-csrf-token': token })
        const result = await route.handler(ctx)
        expect(result.status).toBe(200)
        expect(result.payload.code).toBe(ApiCode.SUCCESS)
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
        const route = getRoute(makeDeps(store, config), '/auth/logout')
        const result = await route.handler(makeContext({ cookie: `wbo_sid=${doc.sid}` }))
        expect(result.status).toBe(403)
        expect(await store.getSession(doc.sid)).not.toBeNull()
    })

    it('带有效 CSRF 时吊销会话并清 Cookie', async () => {
        const store = createMemoryStore()
        const config = makeConfig()
        const doc = await createSession(store, config, 'uid-1', 'password', NOW)
        const route = getRoute(makeDeps(store, config), '/auth/logout')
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
