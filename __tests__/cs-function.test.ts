/**
 * 智能客服云函数与页面测试：校验 0073/0074 同步、三级路由约束与路由装配。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：FAQ 命中直接回复，未命中转人工并留痕 AI 跳过；会话按租户配额限制。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { CsRpc } from '../cloudfunctions/service/lib/cs-rpc'
import type { ServiceScope } from '../cloudfunctions/service/middleware'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { CsEndpoint } from '../cloudfunctions/service/cs.contracts'
import { createServiceScope } from '../cloudfunctions/service/middleware'
import { createCsRoutes } from '../cloudfunctions/service/routes/cs'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<ServiceScope> {
    const scope = createServiceScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/public/cs/session/open',
            path: '/public/cs/session/open',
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

describe('智能客服数据模型', () => {
    it('0073/0124 与 0074/0125 逐字同步，六表 FORCE RLS 与三级路由约束完整', () => {
        const domain = read('modules/mall/cs/database/schema/0073_cs_domain.sql')
        const rpc = read('modules/mall/cs/database/schema/0074_cs_rpc.sql')
        expect(domain).toBe(read('modules/mall/cs/database/migrations/0124_cs_domain.sql'))
        expect(rpc).toBe(read('modules/mall/cs/database/migrations/0125_cs_rpc.sql'))
        expect(domain).toContain("'cs_faq', 'cs_session', 'cs_session_context', 'cs_message', 'ai_call_record', 'wx_cs_account'")
        expect(domain).toContain("EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl)")
        expect(rpc).toContain("v_today_count >= v_quota")
        expect(rpc).toContain("v_match := public.cs_faq_match(p_tenant_id, v_content)")
        expect(rpc).toContain("'SKIPPED', 'AI_NOT_CONFIGURED'")
        expect(rpc).toContain("SET status = 1, route_level = 'HUMAN'")
    })
})

describe('智能客服路由与页面', () => {
    it('契约端点与装配路径一致，公开 4 守卫、管理与内部 5 守卫', () => {
        expect(CsEndpoint.PUBLIC_SESSION_OPEN).toBe('/service/public/cs/session/open')
        expect(CsEndpoint.INTERNAL_FAQ_UPSERT).toBe('/service/internal/cs/faq/upsert')
        const routes = createCsRoutes({} as CsRpc)
        expect(routes).toHaveLength(6)
        for (const route of routes) {
            expect(route.method).toBe('POST')
            expect(route.guards?.length).toBe(route.path.startsWith('/public/') ? 4 : 5)
        }
    })

    it('会话创建与消息追加处理器透传租户和参数，非法输入归一为 400', async () => {
        const rpc = {} as CsRpc
        let opened: unknown = null
        let appended: unknown = null
        rpc.sessionOpen = async (tenantId, input) => {
            opened = { tenantId, ...input }
            return { sessionId: 7, routeLevel: 'FAQ' }
        }
        rpc.messageAppend = async (tenantId, input) => {
            appended = { tenantId, ...input }
            return { routeLevel: 'FAQ', answer: '在订单管理点击发货' }
        }
        const routes = createCsRoutes(rpc)
        const open = routes.find((item) => item.path === '/public/cs/session/open')
        const append = routes.find((item) => item.path === '/public/cs/message/append')
        if (open === undefined || append === undefined) throw new Error('缺少客服路由')
        const first = await open.handler(makeCtx(JSON.stringify({ channel: 'WEB', dailyQuota: 50 })))
        expect(first.status).toBe(200)
        expect(opened).toEqual({ tenantId: 1, channel: 'WEB', dailyQuota: 50 })
        const second = await append.handler(makeCtx(JSON.stringify({ sessionId: 7, content: '如何发货' })))
        expect(second.status).toBe(200)
        expect(appended).toEqual({ tenantId: 1, sessionId: 7, content: '如何发货' })
        await expect(append.handler(makeCtx('{"sessionId":0}'))).rejects.toMatchObject({ status: 400 })
    })

    it('Web 客服控制台页、服务与菜单种子齐备且按 notify:read 授权', () => {
        const meta = read('modules/mall/cs/pages/console/Console.page.ts')
        const page = read('modules/mall/cs/pages/console/ConsolePage.tsx')
        const service = read('modules/mall/cs/services/cs.service.ts')
        const seed = read('modules/mall/cs/database/seeds/0001_cs_menu_seed.sql')
        expect(meta).toContain('NotifyPermission.READ')
        expect(page).toContain('csService.faqList')
        expect(page).toContain('csService.messages')
        expect(service).toContain("'/admin/cs/sessions'")
        expect(seed).toContain("('/cs/console', 'permission', 'notify:read')")
    })
})
