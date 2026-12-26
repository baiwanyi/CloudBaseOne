/**
 * 系统配置守卫测试：覆盖管理密钥、Bearer 会话身份、权限码、租户解析与来源白名单。
 * 复用约定：直接调用导出的守卫工厂，注入假 Bearer 身份解析器与 OptionsScope，不启动 HTTP 服务。
 * 关键约束：无身份 401、权限不足 403；管理密钥与 Bearer 身份分流；公开路由仅在租户为空时回填默认租户。
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { getRolePermissions, PermissionCode } from '@packages/contracts'
import type { TenantIdentity } from '@packages/fn'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { resetConfigForTest } from '../cloudfunctions/options/lib/config'
import { createOptionsScope, type OptionsScope } from '../cloudfunctions/options/middleware/context'
import { createAdminGuard, createCidrGuard, createTenantGuard } from '../cloudfunctions/options/middleware/guards'

const ADMIN_KEY = 'options-admin-key-0123456789abcdef0123456789'

beforeAll(() => {
    process.env['CLOUDBASE_ENV_ID'] = 'test-env'
    process.env['OPTIONS_ENCRYPTION_KEY'] = Buffer.alloc(32, 3).toString('base64')
    process.env['OPTIONS_ADMIN_KEY'] = ADMIN_KEY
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

function makeIdentity(role: 'platform_admin' | 'cashier'): TenantIdentity {
    return {
        uid: 'uid-1',
        tenantId: 1,
        roleCode: role,
        userName: '测试',
        storeIds: [],
        permissions: getRolePermissions(role),
    }
}

function fakeResolver(
    result: TenantIdentity | null,
): () => Promise<TenantIdentity | null> {
    return async () => result
}

describe('管理密钥守卫', () => {
    it('错误管理密钥时拒绝 401', async () => {
        const guard = createAdminGuard()
        await expect(guard(makeRequest({ authorization: 'Bearer wrong-key' }), makeScope())).rejects.toMatchObject({
            status: 401,
            code: 'AUTH_INVALID',
        })
    })

    it('正确管理密钥通过并记录鉴权方式', async () => {
        const guard = createAdminGuard()
        const scope = makeScope()
        await guard(makeRequest({ authorization: `Bearer ${ADMIN_KEY}` }), scope)
        expect(scope.authMode).toBe('admin')
        expect(scope.keyId).not.toBeNull()
    })
})

describe('Bearer 会话守卫', () => {
    it('无身份时拒绝 401', async () => {
        const guard = createAdminGuard(PermissionCode.CONFIG_MANAGE, fakeResolver(null))
        await expect(guard(makeRequest({}), makeScope())).rejects.toMatchObject({ status: 401, code: 'AUTH_INVALID' })
    })

    it('有效身份与权限码通过并回填 uid 与 tenantId', async () => {
        const guard = createAdminGuard(
            PermissionCode.CONFIG_MANAGE,
            fakeResolver(makeIdentity('platform_admin')),
        )
        const scope = makeScope()
        await guard(makeRequest({ authorization: 'Bearer sdk-token' }), scope)
        expect(scope.authMode).toBe('session')
        expect(scope.sessionUid).toBe('uid-1')
        expect(scope.tenantId).toBe(1)
    })

    it('权限码不足时拒绝 403', async () => {
        const guard = createAdminGuard(
            PermissionCode.CONFIG_MANAGE,
            fakeResolver(makeIdentity('cashier')),
        )
        await expect(guard(makeRequest({ authorization: 'Bearer sdk-token' }), makeScope())).rejects.toMatchObject({
            status: 403,
            code: 'AUTH_FORBIDDEN',
        })
    })
})

describe('来源白名单守卫', () => {
    it('未配置 CIDR 时默认放行', () => {
        expect(() => createCidrGuard()(makeRequest({}), makeScope())).not.toThrow()
    })
})

describe('租户解析守卫', () => {
    it('公开路由缺省回填服务端单租户，忽略客户端传入的 tenantId', () => {
        const guard = createTenantGuard()
        const scope = makeScope()
        guard(makeRequest({}, JSON.stringify({ tenantId: 'tenant-a' })), scope)
        expect(scope.tenantId).toBe(1)
    })

    it('已由身份推导租户时不被覆盖', () => {
        const guard = createTenantGuard()
        const scope = makeScope()
        scope.tenantId = 7
        guard(makeRequest({}, '{}'), scope)
        expect(scope.tenantId).toBe(7)
    })
})
