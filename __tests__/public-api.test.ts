/**
 * 消费端开放 API 测试：覆盖开放清单一致性、权限自省、CIDR 与限流守卫、Uploads 模块目录契约。
 * 复用约定：读取契约常量与路由源码做静态断言，直接调用纯函数与守卫工厂验证行为，不启动 HTTP 服务。
 * 关键约束：开放清单不含管理面与内部端点；匿名仅空权限码；超限返回 429、来源拒绝返回 403。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { BASE_FILE_MODULES, PUBLIC_API_ENDPOINTS, SYSTEM_OPTION_DEFINITIONS } from '@packages/contracts'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { createAuthScope } from '../cloudfunctions/auth/middleware/context'
import { createCidrGuard, createRateGuard } from '../cloudfunctions/auth/middleware/guards'
import { buildPublicPermissions } from '../cloudfunctions/auth/routes/public'
import { createSystemScope } from '../cloudfunctions/system/middleware/context'
import { createPublicRateGuard } from '../cloudfunctions/system/middleware/guards'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

/** 构造测试请求 */
function makeRequest(clientIp: string, rawBody = '{}'): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-public-1',
        startedAt: 1000,
        method: 'POST',
        rawPath: '/public/permissions',
        path: '/public/permissions',
        headers: {},
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp,
    }
}

describe('消费端开放端点清单', () => {
    it('仅收录 POST 与公开路径，不含管理面和内部端点', () => {
        expect(PUBLIC_API_ENDPOINTS.length).toBe(22)
        for (const endpoint of PUBLIC_API_ENDPOINTS) {
            expect(endpoint.method).toBe('POST')
            expect(endpoint.path).not.toContain('/admin/')
            expect(endpoint.path).not.toContain('/internal/')
        }
    })

    it('清单中的每条端点均在对应云函数路由表中声明', () => {
        const sources: Record<string, string> = {
            service: read('cloudfunctions/service/routes/shared.ts') + read('cloudfunctions/service/routes/file.ts'),
            options: read('cloudfunctions/options/routes/public.ts'),
            content:
                read('cloudfunctions/content/routes/shared.ts') +
                read('cloudfunctions/content/routes/discovery.ts') +
                read('cloudfunctions/content/routes/miniprogram.ts') +
                read('cloudfunctions/content/routes/posts.ts') +
                read('cloudfunctions/content/routes/public.ts') +
                read('cloudfunctions/content/routes/sites/public.ts') +
                read('cloudfunctions/content/routes/sites/shared.ts'),
            auth: read('cloudfunctions/auth/routes/public.ts'),
            system: read('cloudfunctions/system/routes.ts'),
        }
        for (const endpoint of PUBLIC_API_ENDPOINTS) {
            expect(sources[endpoint.group], endpoint.path).toContain(
                `'${endpoint.path.replace(new RegExp(`^/${endpoint.group}`), '')}'`,
            )
        }
    })
})

describe('权限与开放端点自省', () => {
    it('匿名身份返回空权限码与开放端点清单', () => {
        const result = buildPublicPermissions(null)
        expect(result.authenticated).toBe(false)
        expect(result.permissions).toEqual([])
        expect(result.endpoints).toEqual(PUBLIC_API_ENDPOINTS)
    })

    it('已登录身份返回权限码且不回传令牌或租户用户', () => {
        const result = buildPublicPermissions({
            uid: 'uid-1',
            tenantId: 1,
            roleCode: 'platform_admin',
            userName: '管理员',
            permissions: ['content:read', 'file:manage'],
        })
        expect(result.authenticated).toBe(true)
        expect(result.permissions).toEqual(['content:read', 'file:manage'])
        expect(JSON.stringify(result)).not.toContain('userName')
        expect(JSON.stringify(result)).not.toContain('token')
    })
})

describe('认证函数来源与限流守卫', () => {
    it('来源白名单命中时放行', () => {
        const guard = createCidrGuard(['10.0.0.0/8'])
        expect(() => guard(makeRequest('10.1.2.3'), createAuthScope({ requestId: 'r1', startedAt: 1 }))).not.toThrow()
    })

    it('来源白名单未命中时拒绝 403', () => {
        const guard = createCidrGuard(['10.0.0.0/8'])
        expect(() =>
            guard(makeRequest('192.168.1.9'), createAuthScope({ requestId: 'r2', startedAt: 1 })),
        ).toThrowError(expect.objectContaining({ status: 403, code: 'AUTH_FORBIDDEN' }))
    })

    it('未配置来源白名单时放行', () => {
        const guard = createCidrGuard(null)
        expect(() =>
            guard(makeRequest('203.0.113.1'), createAuthScope({ requestId: 'r3', startedAt: 1 })),
        ).not.toThrow()
    })

    it('同一 IP 超过每分钟 120 次时返回 429', () => {
        const guard = createRateGuard()
        const scope = createAuthScope({ requestId: 'r4', startedAt: 1 })
        for (let index = 0; index < 120; index += 1) {
            guard(makeRequest('198.51.100.1'), scope)
        }
        expect(() => guard(makeRequest('198.51.100.1'), scope)).toThrowError(
            expect.objectContaining({ status: 429, code: 'RATE_LIMITED' }),
        )
    })
})

describe('系统公开端点限流守卫', () => {
    it('同一 IP 超过每分钟 60 次时返回 429', () => {
        const guard = createPublicRateGuard()
        const scope = { ...createSystemScope({ requestId: 'r5', startedAt: 1 }), clientIp: '198.51.100.2' }
        for (let index = 0; index < 60; index += 1) {
            guard(makeRequest('198.51.100.2'), scope)
        }
        expect(() => guard(makeRequest('198.51.100.2'), scope)).toThrowError(
            expect.objectContaining({ status: 429, code: 'RATE_LIMITED' }),
        )
    })
})

describe('Uploads 模块目录与公开配置契约', () => {
    it('基座仅内置 attachment，历史 doc 目录由迁移移除，运行时由 file_module_list 下发', () => {
        expect(BASE_FILE_MODULES.map((item) => item.key)).toEqual(['attachment'])
        const seed = read('packages/database/migrations/0136_file_module_settings.sql')
        expect(seed).toContain("(1, 'attachment', '附件', 4, 1)")
        expect(seed).not.toContain("'avatar'")
        expect(seed).not.toContain("'product'")
        const cleanup = read('packages/database/migrations/0154_remove_doc_file_module.sql')
        expect(cleanup).toContain("SET module = 'attachment'")
        expect(cleanup).toContain("WHERE module_key = 'doc'")
        expect(read('cloudfunctions/service/routes/file.ts')).toContain('rpc.fileModuleList')
        expect(read('packages/database/schema/0025_files_rpc.sql')).toContain(
            'CREATE OR REPLACE FUNCTION public.file_module_list',
        )
    })

    it('公开配置目录仅取白名单且排除 secret 类型', () => {
        const secretKeys = SYSTEM_OPTION_DEFINITIONS.filter((item) => item.valueType === 'secret').map(
            (item) => item.key,
        )
        expect(secretKeys).toEqual([])
        expect(read('cloudfunctions/options/routes/public.ts')).toContain('listPublicOptionKeys(tenantId)')
        expect(read('packages/database/schema/0014_public_option.sql')).toContain(
            'CREATE TABLE IF NOT EXISTS cbos.public_option',
        )
        expect(read('packages/database/migrations/0137_public_option.sql')).toContain('c.is_encrypted = false')
    })
})

describe('认证入口管道', () => {
    it('公开权限端点经完整守卫与管道返回 200，匿名权限为空', async () => {
        vi.stubEnv('CLOUDBASE_ENV_ID', 'test-env')
        vi.stubEnv('CLOUDBASE_APIKEY', 'test-api-key')
        const { main } = await import('../cloudfunctions/auth/index')
        const response = await main({
            httpMethod: 'POST',
            path: '/auth/public/permissions',
            headers: { 'content-type': 'application/json' },
            body: '{}',
        })
        expect(response.statusCode).toBe(200)
        const payload = JSON.parse(response.body) as { result: { authenticated: boolean; permissions: string[] } }
        expect(payload.result.authenticated).toBe(false)
        expect(payload.result.permissions).toEqual([])
        vi.unstubAllEnvs()
    })
})
