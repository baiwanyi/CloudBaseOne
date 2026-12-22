/**
 * 系统配置守卫负向测试：覆盖管理密钥、会话鉴权、租户解析与来源白名单的拒绝路径。
 * 复用约定：直接调用导出的守卫工厂，注入 OptionsScope 与最小请求对象，不启 HTTP 服务。
 * 关键约束：负向用例必须证明无凭据/错误凭据/权限不足/缺租户被拒，且拒绝码可识别。
 */
import { hmacSha256Hex, type CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { beforeAll, describe, expect, it } from 'vitest'
import type { SessionAuthStore } from '../cloudfunctions/options/lib/session-auth'
import { resetConfigForTest } from '../cloudfunctions/options/lib/config'
import { OptionsRequestError } from '../cloudfunctions/options/lib/response'
import { createOptionsScope, type OptionsScope } from '../cloudfunctions/options/middleware/context'
import { createAdminGuard, createCidrGuard, createTenantGuard } from '../cloudfunctions/options/middleware/guards'

const ADMIN_KEY = 'options-admin-key-0123456789abcdef0123456789'
const CSRF_SECRET = 'test-csrf-secret'
const SID = 'a'.repeat(64)

beforeAll(() => {
    process.env['CLOUDBASE_ENV_ID'] = 'test-env'
    process.env['OPTIONS_ENCRYPTION_KEY'] = Buffer.alloc(32, 3).toString('base64')
    process.env['OPTIONS_ADMIN_KEY'] = ADMIN_KEY
    process.env['CSRF_TOKEN_SECRET'] = CSRF_SECRET
    delete process.env['OPTIONS_ALLOWED_CIDRS']
    resetConfigForTest()
})

function makeScope(): OptionsScope {
    return createOptionsScope({ requestId: 'req-1', startedAt: 1000 })
}

function makeRequest(headers: Record<string, string>, rawBody = '{}'): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: 1000,
        method: 'POST',
        rawPath: '/admin/list',
        path: '/admin/list',
        headers,
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

function makeSessionStore(permissions: string[]): SessionAuthStore {
    return {
        getSession: async (sid) => (sid === SID ? { uid: 'uid-1', expiresAt: Date.now() + 60_000, revoked: false } : null),
        readPermissions: async () => permissions,
    }
}

function sessionHeaders(): Record<string, string> {
    return {
        cookie: `wbo_sid=${SID}`,
        'x-csrf-token': hmacSha256Hex(CSRF_SECRET, `csrf:${SID}`),
    }
}

describe('管理密钥守卫', () => {
    it('错误管理密钥时拒绝 401', async () => {
        const guard = createAdminGuard()
        await expect(guard(makeRequest({ authorization: 'Bearer wrong-key' }), makeScope()))
            .rejects.toMatchObject({ status: 401, code: 'AUTH_INVALID' })
    })

    it('正确管理密钥通过并记录鉴权方式', async () => {
        const guard = createAdminGuard()
        const scope = makeScope()
        await guard(makeRequest({ authorization: `Bearer ${ADMIN_KEY}` }), scope)
        expect(scope.authMode).toBe('admin')
        expect(scope.keyId).not.toBeNull()
    })
})

describe('会话鉴权守卫', () => {
    it('无凭据时拒绝 401', async () => {
        const guard = createAdminGuard('options:read', makeSessionStore(['options:read']))
        await expect(guard(makeRequest({}), makeScope()))
            .rejects.toMatchObject({ status: 401, code: 'AUTH_INVALID' })
    })

    it('有效会话与权限码通过并记录 uid', async () => {
        const guard = createAdminGuard('options:read', makeSessionStore(['options:read']))
        const scope = makeScope()
        await guard(makeRequest(sessionHeaders()), scope)
        expect(scope.authMode).toBe('session')
        expect(scope.sessionUid).toBe('uid-1')
    })

    it('权限码不足时拒绝 403', async () => {
        const guard = createAdminGuard('options:update', makeSessionStore(['options:read']))
        await expect(guard(makeRequest(sessionHeaders()), makeScope()))
            .rejects.toMatchObject({ status: 403, code: 'AUTH_FORBIDDEN' })
    })

    it('CSRF 错误时拒绝 401', async () => {
        const guard = createAdminGuard('options:read', makeSessionStore(['options:read']))
        await expect(guard(makeRequest({ cookie: `wbo_sid=${SID}`, 'x-csrf-token': 'wrong' }), makeScope()))
            .rejects.toMatchObject({ status: 401, code: 'AUTH_INVALID' })
    })
})

describe('来源白名单守卫', () => {
    it('未配置 CIDR 时默认放行', () => {
        expect(() => createCidrGuard()(makeRequest({}), makeScope())).not.toThrow()
    })
})

describe('租户解析守卫', () => {
    it('body 缺少 tenantId 时拒绝 400', () => {
        expect(() => createTenantGuard('body')(makeRequest({}, '{}'), makeScope()))
            .toThrow(OptionsRequestError)
    })

    it('body 含 tenantId 时回填到作用域', () => {
        const guard = createTenantGuard('body')
        const scope = makeScope()
        guard(makeRequest({}, JSON.stringify({ tenantId: 'tenant-a' })), scope)
        expect(scope.tenantId).toBe('tenant-a')
    })

    it('query 含 tenantId 时回填到作用域', () => {
        const guard = createTenantGuard('query')
        const scope = makeScope()
        const request = makeRequest({})
        request.query['tenantId'] = 'tenant-b'
        guard(request, scope)
        expect(scope.tenantId).toBe('tenant-b')
    })
})
