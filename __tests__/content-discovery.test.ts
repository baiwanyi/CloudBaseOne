/**
 * 内容发现与审核测试：校验 0052-0059 迁移同步、云函数端点守卫与 Web 审核页装配。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：收藏与浏览历史按顾客归属；敏感词分级检测；审核与告警处理身份由会话推导。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ContentEndpoint } from '@packages/contracts'
import type { DiscoveryRpc } from '../cloudfunctions/content/lib/discovery-rpc'
import type { ContentScope } from '../cloudfunctions/content/middleware'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { createContentScope } from '../cloudfunctions/content/middleware'
import { createDiscoveryRoutes } from '../cloudfunctions/content/routes/discovery'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<ContentScope> {
    const scope = createContentScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-staff'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/admin/audit/decide',
            path: '/admin/audit/decide',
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
    ['modules/mall/mall/database/schema/0052_discovery_domain.sql', 'modules/mall/mall/database/migrations/0103_discovery_domain.sql'],
    ['modules/mall/mall/database/schema/0053_discovery_rpc.sql', 'modules/mall/mall/database/migrations/0104_discovery_rpc.sql'],
    ['modules/mall/mall/database/schema/0054_operations_domain.sql', 'modules/mall/mall/database/migrations/0105_operations_domain.sql'],
    ['modules/mall/mall/database/schema/0055_operations_rpc.sql', 'modules/mall/mall/database/migrations/0106_operations_rpc.sql'],
    ['modules/mall/content/database/schema/0056_content_audit_domain.sql', 'modules/mall/content/database/migrations/0107_content_audit_domain.sql'],
    ['modules/mall/content/database/schema/0057_content_audit_rpc.sql', 'modules/mall/content/database/migrations/0108_content_audit_rpc.sql'],
    ['modules/mall/mall/database/schema/0058_risk_domain.sql', 'modules/mall/mall/database/migrations/0109_risk_domain.sql'],
    ['modules/mall/mall/database/schema/0059_risk_rpc.sql', 'modules/mall/mall/database/migrations/0110_risk_rpc.sql'],
]

describe('内容发现与审核数据模型', () => {
    it('0052-0059 与 0103-0110 逐字同步，全部租户表 FORCE RLS', () => {
        for (const [schema, migration] of PAIRS) {
            expect(read(schema)).toBe(read(migration))
        }
        for (const table of [
            'search_hot_word', 'customer_favorite', 'customer_view_history',
            'ad_slot', 'ad_material', 'announcement', 'mini_program_item',
            'sensitive_word', 'content_audit', 'risk_rule', 'risk_alert',
        ]) {
            const sql = read(PAIRS.find(([schema]) => read(schema).includes(`CREATE TABLE IF NOT EXISTS cbos.${table}`))?.[0] ?? '')
            expect(sql).toContain(`CREATE TABLE IF NOT EXISTS cbos.${table}`)
            expect(read(PAIRS.find(([schema]) => read(schema).includes(`CREATE TABLE IF NOT EXISTS cbos.${table}`))?.[0] ?? '')).toContain('FORCE ROW LEVEL SECURITY')
        }
    })

    it('广告档位服务端注入、敏感词分级、审核双人分离与告警幂等约束完整', () => {
        expect(read('modules/mall/mall/database/schema/0055_operations_rpc.sql')).toContain("m.tier = 'ALL' OR m.tier = COALESCE(NULLIF(btrim(p_tier), ''), 'FREE')")
        expect(read('modules/mall/content/database/schema/0057_content_audit_rpc.sql')).toContain("v_level := 'BLOCK'")
        expect(read('modules/mall/content/database/schema/0057_content_audit_rpc.sql')).toContain('v_row.submit_by = v_audit_by')
        expect(read('modules/mall/content/database/schema/0056_content_audit_domain.sql')).toContain('ck_content_audit_separation')
        expect(read('modules/mall/mall/database/schema/0058_risk_domain.sql')).toContain('CREATE UNIQUE INDEX IF NOT EXISTS uq_risk_alert_pending')
        expect(read('modules/mall/mall/database/schema/0059_risk_rpc.sql')).toContain('WHERE status = 0 DO NOTHING')
    })
})

describe('内容发现与审核路由', () => {
    it('契约端点与装配路径一致，公开面 2 守卫、管理面 6 守卫', () => {
        const routes = createDiscoveryRoutes({} as DiscoveryRpc)
        expect(routes).toHaveLength(10)
        expect(ContentEndpoint.PUBLIC_SEARCH_LOG).toBe('/content/public/search/log')
        expect(ContentEndpoint.ADMIN_AUDIT_DECIDE).toBe('/content/admin/audit/decide')
        for (const route of routes) {
            expect(route.method).toBe('POST')
            expect(route.guards?.length).toBe(route.path.startsWith('/public/') ? 2 : 6)
        }
    })

    it('审核与告警处理身份取会话 uid，敏感词检测透传文本', async () => {
        const rpc = {} as DiscoveryRpc
        let auditPayload: unknown = null
        let checkText: string | null = null
        rpc.contentAuditDecide = async (tenantId, input) => {
            auditPayload = { tenantId, ...input }
            return { id: input.id, status: input.status }
        }
        rpc.sensitiveWordCheck = async (_tenantId, text) => {
            checkText = text
            return { level: 'BLOCK', hits: [{ word: '违规', level: 'BLOCK' }] }
        }
        const routes = createDiscoveryRoutes(rpc)
        const decide = routes.find((item) => item.path === '/admin/audit/decide')
        const check = routes.find((item) => item.path === '/admin/sensitive/check')
        if (decide === undefined || check === undefined) throw new Error('缺少审核路由')
        const decided = await decide.handler(makeCtx(JSON.stringify({ id: 3, status: 1, auditBy: 'forged' })))
        expect(decided.status).toBe(200)
        expect(auditPayload).toEqual({ tenantId: 1, id: 3, status: 1, auditBy: 'uid-staff' })
        const checked = await check.handler(makeCtx(JSON.stringify({ text: '包含违规内容' })))
        expect(checked.status).toBe(200)
        expect(checkText).toBe('包含违规内容')
        await expect(decide.handler(makeCtx('{"id":0,"status":1}'))).rejects.toMatchObject({ status: 400 })
    })

    it('Web 审核页、服务与菜单种子齐备且按 content:update 控制写操作', () => {
        const meta = read('modules/mall/content/pages/moderation/Moderation.page.ts')
        const page = read('modules/mall/content/pages/moderation/ModerationPage.tsx')
        const service = read('modules/mall/content/services/moderation.service.ts')
        const seed = read('modules/mall/content/database/seeds/0001_moderation_menu_seed.sql')
        expect(meta).toContain('PermissionCode.CONTENT_READ')
        expect(page).toContain('PermissionCode.CONTENT_UPDATE')
        expect(page).toContain('moderationService.decideAudit')
        expect(service).toContain("'/admin/sensitive/check'")
        expect(service).toContain("'/admin/risk/alerts/handle'")
        expect(seed).toContain("('/content/moderation', 'permission', 'content:read')")
    })
})
