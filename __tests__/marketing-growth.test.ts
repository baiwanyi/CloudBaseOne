/**
 * 场景代理与接龙测试：校验 0060-0065 迁移同步、关键幂等约束与 marketing 云函数路由装配。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：访问日志只存脱敏 visitorKey；计佣与接龙支付成功幂等；提现审核双人分离。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MarketingRpc } from '../cloudfunctions/marketing/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { MarketingEndpoint } from '../cloudfunctions/marketing/marketing.contracts'
import { createMarketingScope, type MarketingScope } from '../cloudfunctions/marketing/middleware'
import { buildRoutes } from '../cloudfunctions/marketing/routes'
import { MARKETING_PATHS } from '../cloudfunctions/marketing/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<MarketingScope> {
    const scope = createMarketingScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-staff'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/public/scene/visit',
            path: '/public/scene/visit',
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

const PAIRS: ReadonlyArray<readonly [string, string]> = [
    ['modules/mall/scene/database/schema/0060_scene_engagement.sql', 'modules/mall/scene/database/migrations/0111_scene_engagement.sql'],
    ['modules/mall/scene/database/schema/0061_scene_engagement_rpc.sql', 'modules/mall/scene/database/migrations/0112_scene_engagement_rpc.sql'],
    ['modules/mall/agent/database/schema/0062_agent_domain.sql', 'modules/mall/agent/database/migrations/0113_agent_domain.sql'],
    ['modules/mall/agent/database/schema/0063_agent_rpc.sql', 'modules/mall/agent/database/migrations/0114_agent_rpc.sql'],
    ['modules/mall/agent/database/schema/0064_collection_quote_domain.sql', 'modules/mall/agent/database/migrations/0115_collection_quote_domain.sql'],
    ['modules/mall/agent/database/schema/0065_collection_quote_rpc.sql', 'modules/mall/agent/database/migrations/0116_collection_quote_rpc.sql'],
]

describe('场景代理与接龙数据模型', () => {
    it('0060-0065 与 0111-0116 逐字同步，全部租户表 FORCE RLS', () => {
        for (const [schema, migration] of PAIRS) {
            expect(read(schema)).toBe(read(migration))
        }
        for (const table of [
            'scene_visit_log', 'scene_daily_stats', 'mini_program_code', 'merchant_profile',
            'agent_level', 'agent', 'agent_team_relation', 'agent_commission', 'agent_withdraw',
            'collection_activity', 'collection_participant', 'customer_quote', 'customer_quote_item',
        ]) {
            const pair = PAIRS.find(([schema]) => read(schema).includes(`CREATE TABLE IF NOT EXISTS cbos.${table}`))
            expect(pair).toBeDefined()
            const sql = read(pair?.[0] ?? '')
            expect(sql).toContain(`CREATE TABLE IF NOT EXISTS cbos.${table}`)
            expect(sql).toContain('FORCE ROW LEVEL SECURITY')
        }
    })

    it('计佣、提现、接龙与报价的关键幂等和安全约束完整', () => {
        expect(read('modules/mall/scene/database/schema/0060_scene_engagement.sql')).toContain("visitor_key ~ '^[A-Za-z0-9_-]{8,64}$'")
        expect(read('modules/mall/agent/database/schema/0062_agent_domain.sql')).toContain('CONSTRAINT uq_agent_commission UNIQUE (tenant_id, order_id, agent_id)')
        expect(read('modules/mall/agent/database/schema/0062_agent_domain.sql')).toContain('audit_by IS DISTINCT FROM apply_by')
        expect(read('modules/mall/agent/database/schema/0063_agent_rpc.sql')).toContain("v_amount > v_earned - v_withdrawn")
        expect(read('modules/mall/agent/database/schema/0064_collection_quote_domain.sql')).toContain("channel IN ('POS', 'DELIVERY', 'MALL', 'COLLECTION')")
        expect(read('modules/mall/agent/database/schema/0065_collection_quote_rpc.sql')).toContain("'COLLECTION'")
        expect(read('modules/mall/agent/database/schema/0064_collection_quote_domain.sql')).toContain('CONSTRAINT uq_collection_participant UNIQUE (tenant_id, activity_id, customer_id)')
    })
})

describe('场景代理与接龙路由', () => {
    it('契约端点与装配路径一致，公开面 2 守卫、管理面 5 守卫', () => {
        expect(MarketingEndpoint.PUBLIC_SCENE_VISIT).toBe(`/marketing${MARKETING_PATHS.publicSceneVisit}`)
        expect(MarketingEndpoint.AGENT_WITHDRAW_AUDIT).toBe(`/marketing${MARKETING_PATHS.agentWithdrawAudit}`)
        const routes = buildRoutes({} as MarketingRpc)
        expect(routes).toHaveLength(20)
        for (const route of routes) {
            expect(route.method).toBe('POST')
            expect(route.guards?.length).toBe(route.path.startsWith('/public/') ? 2 : 5)
        }
    })

    it('公开场景访问与提现审核处理器透传租户与会话身份', async () => {
        const rpc = {} as MarketingRpc
        let visit: unknown = null
        let audit: unknown = null
        rpc.sceneVisitLogAdd = async (tenantId, input) => {
            visit = { tenantId, ...input }
            return { sceneCode: input.sceneCode }
        }
        rpc.agentWithdrawAudit = async (tenantId, input) => {
            audit = { tenantId, ...input }
            return { id: input.id, status: 1 }
        }
        const routes = buildRoutes(rpc)
        const visitRoute = routes.find((item) => item.path === MARKETING_PATHS.publicSceneVisit)
        const auditRoute = routes.find((item) => item.path === MARKETING_PATHS.agentWithdrawAudit)
        if (visitRoute === undefined || auditRoute === undefined) throw new Error('缺少场景或提现路由')
        const first = await visitRoute.handler(
            makeCtx(JSON.stringify({ sceneCode: 'MALL2026', visitorKey: 'abcdef1234567890' })),
        )
        expect(first.status).toBe(200)
        expect(visit).toEqual({ tenantId: 1, sceneCode: 'MALL2026', visitorKey: 'abcdef1234567890' })
        const second = await auditRoute.handler(makeCtx(JSON.stringify({ id: 3, approved: true, auditBy: 'forged' })))
        expect(second.status).toBe(200)
        expect(audit).toEqual({ tenantId: 1, id: 3, approved: true, auditBy: 'uid-staff' })
        await expect(visitRoute.handler(makeCtx('{"sceneCode":"A B"}'))).rejects.toMatchObject({ status: 400 })
    })

    it('Web 场景代理接龙页、服务与菜单种子齐备且按 promotion:manage 控制审核', () => {
        expect(read('modules/mall/agent/database/schema/0066_agent_withdraw_list.sql')).toBe(
            read('modules/mall/agent/database/migrations/0117_agent_withdraw_list.sql'),
        )
        const meta = read('modules/mall/marketing/pages/growth/Growth.page.ts')
        const page = read('modules/mall/marketing/pages/growth/GrowthPage.tsx')
        const service = read('modules/mall/marketing/services/growth.service.ts')
        const seed = read('modules/mall/marketing/database/seeds/0010_growth_menu_seed.sql')
        expect(meta).toContain('MarketingPermission.READ')
        expect(page).toContain('MarketingPermission.MANAGE')
        expect(page).toContain('growthService.auditWithdraw')
        expect(service).toContain("'/marketing/agent/withdraw/list'")
        expect(service).toContain("'/marketing/collections/list'")
        expect(seed).toContain("('/marketing/growth', 'permission', 'promotion:read')")
    })
})
