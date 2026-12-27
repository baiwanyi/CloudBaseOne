/**
 * 官网内容与预渲染测试：校验 0071/0072 同步、联系表单安全约束与构建期静态 HTML 产物。
 * 复用约定：SQL 静态断言、路由内存桩与预渲染产物检查，不连接数据库。
 * 关键约束：ipHash 由服务端按 clientIp 生成，不接受客户端伪造；手机号脱敏存储。
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ContentEndpoint } from '@packages/contracts'
import type { ContentScope } from '../cloudfunctions/content/middleware'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { createContentScope } from '../cloudfunctions/content/middleware'
import { createWebsiteRoutes, type WebsiteRpc } from '../cloudfunctions/content/routes/website'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<ContentScope> {
    const scope = createContentScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.clientIp = '1.2.3.4'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/public/contact/submit',
            path: '/public/contact/submit',
            headers: { 'content-type': 'application/json' },
            query: {},
            rawBody,
            bodyBytes: rawBody.length,
            bodyDigest: '',
            clientIp: '1.2.3.4',
        },
        scope,
        params: {},
    }
}

describe('官网数据模型', () => {
    it('0071/0122 与 0072/0123 逐字同步，五表 FORCE RLS 且联系表单执行敏感词与分级限流', () => {
        const domain = read('packages/database/schema/0071_website_domain.sql')
        const rpc = read('packages/database/schema/0072_website_rpc.sql')
        expect(domain).toBe(read('packages/database/migrations/0122_website_domain.sql'))
        expect(rpc).toBe(read('packages/database/migrations/0123_website_rpc.sql'))
        expect(domain).toContain("'site_content', 'pricing_plan', 'help_article', 'contact_message', 'ad_slots'")
        expect(domain).toContain("EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl)")
        expect(rpc).toContain('public.sensitive_word_check(1,')
        expect(rpc).toContain("m.created_at >= NOW() - INTERVAL '1 minute'")
        expect(rpc).toContain("m.created_at >= NOW() - INTERVAL '1 hour'")
        expect(rpc).toContain("v_phone_mask := '****' || right(v_phone, 4)")
        expect(rpc).toContain("CONTENT_BLOCKED")
        expect(rpc).toContain("RATE_LIMITED")
    })
})

describe('官网公开端点与预渲染', () => {
    it('契约端点与装配路径一致，6 条公开端点均含 2 段守卫', () => {
        expect(ContentEndpoint.PUBLIC_CONTACT_SUBMIT).toBe('/content/public/contact/submit')
        expect(ContentEndpoint.PUBLIC_PRICING_PLANS).toBe('/content/public/pricing/plans')
        const routes = createWebsiteRoutes({} as WebsiteRpc)
        expect(routes).toHaveLength(6)
        for (const route of routes) {
            expect(route.method).toBe('POST')
            expect(route.guards?.length).toBe(2)
        }
    })

    it('联系表单由服务端按 clientIp 生成 ipHash，忽略客户端伪造值', async () => {
        const rpc = {} as WebsiteRpc
        let captured: Record<string, unknown> | null = null
        rpc.contactSubmit = async (input) => {
            captured = input
            return { id: 1, status: 0 }
        }
        const routes = createWebsiteRoutes(rpc)
        const submit = routes.find((item) => item.path === '/public/contact/submit')
        if (submit === undefined) throw new Error('缺少联系提交路由')
        const result = await submit.handler(
            makeCtx(JSON.stringify({ name: '访客', content: '咨询套餐', ipHash: 'forgedhash123456' })),
        )
        expect(result.status).toBe(200)
        expect(captured).toMatchObject({ name: '访客', content: '咨询套餐' })
        expect(captured?.ipHash).toBeDefined()
        expect(captured?.ipHash).not.toBe('forgedhash123456')
        await expect(submit.handler(makeCtx('{"name":""}'))).rejects.toMatchObject({ status: 400 })
    })

    it('构建期按 PRERENDER_PATHS 输出七页静态 HTML 且包含服务端渲染内容', () => {
        const script = read('apps/src/pages/Sites/website/scripts/prerender.mjs')
        expect(script).toContain('createStaticHandler')
        expect(script).toContain('createStaticRouter')
        expect(script).toContain('renderToString')
        expect(script).toContain('PRERENDER_PATHS')
        for (const path of ['', 'product', 'pricing', 'help', 'contact', 'tenant/demo', 'help/getting-started']) {
            const file = resolve(process.cwd(), `apps/src/pages/Sites/website/dist${path ? `/${path}` : ''}/index.html`)
            expect(existsSync(file)).toBe(true)
            expect(readFileSync(file, 'utf8')).toContain('<h1>')
        }
        expect(read('apps/src/pages/Sites/website/dist/index.html')).toContain('微边商户运营平台')
    })

    it('构建期支持经内容云函数公开端点同步动态内容并按 PRERENDER_PATHS 增量重建', () => {
        const script = read('apps/src/pages/Sites/website/scripts/prerender.mjs')
        const data = read('apps/src/pages/Sites/website/src/data.ts')
        const routes = read('apps/src/pages/Sites/website/src/routes.tsx')
        expect(script).toContain('WEBIAN_CONTENT_API_BASE')
        expect(script).toContain('AbortSignal.timeout(CONTENT_TIMEOUT_MS)')
        expect(script).toContain('__WEBIAN_SITE_CONTENT__')
        for (const endpoint of [
            '/content/public/site/content',
            '/content/public/pricing/plans',
            '/content/public/help/articles',
            '/content/public/help/article',
        ]) {
            expect(script).toContain(endpoint)
        }
        expect(data).toContain('export interface SiteDynamicContent')
        expect(data).toContain('export function getSiteDynamicContent')
        expect(routes).toContain('getSiteDynamicContent()')
        expect(routes).toContain('dynamic?.pricingPlans ?? PRICING_PLANS')
    })
})
