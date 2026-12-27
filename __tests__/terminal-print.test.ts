/**
 * 终端打印测试：校验 0079/0080 同步、任务幂等与内容快照、补打审计及云函数/Web 装配。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：任务按 (tenant_id, order_id, print_type) 幂等；小票快照不含收货手机号；补打写审计。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { TerminalRpc } from '../cloudfunctions/terminal/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { createTerminalScope, type TerminalScope } from '../cloudfunctions/terminal/middleware'
import { buildRoutes } from '../cloudfunctions/terminal/routes'
import { TERMINAL_PATHS } from '../cloudfunctions/terminal/routes/shared'
import { TerminalEndpoint } from '../cloudfunctions/terminal/terminal.contracts'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<TerminalScope> {
    const scope = createTerminalScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-admin'
    scope.operator = 'internal:key123456'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/admin/print/reprint',
            path: '/admin/print/reprint',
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

describe('终端打印数据模型', () => {
    it('0079/0130 与 0080/0131 逐字同步，四表 FORCE RLS 且避开物流 print_record 表名', () => {
        const domain = read('modules/miniprogram/terminal/database/schema/0079_print_domain.sql')
        const rpc = read('modules/miniprogram/terminal/database/schema/0080_print_rpc.sql')
        expect(domain).toBe(read('modules/miniprogram/terminal/database/migrations/0130_print_domain.sql'))
        expect(rpc).toBe(read('modules/miniprogram/terminal/database/migrations/0131_print_rpc.sql'))
        expect(domain).toContain('CREATE TABLE IF NOT EXISTS cbos.print_task_record')
        expect(domain).toContain('CONSTRAINT uq_print_task UNIQUE (tenant_id, order_id, print_type)')
        expect(domain).toContain("EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl)")
        expect(rpc).toContain("COALESCE(NULLIF(btrim(COALESCE(p_payload->>'printType', '')), ''), 'RECEIPT')")
        expect(rpc).toContain("CASE WHEN v_print_type = 'MALL_ORDER' THEN v_order.receiver_phone ELSE '' END")
        expect(rpc).toContain('is_reprint')
    })
})

describe('终端打印路由与页面', () => {
    it('契约端点与装配路径一致，12 条端点均含五段守卫', () => {
        expect(TerminalEndpoint.INTERNAL_PRINT_PENDING).toBe(`/terminal${TERMINAL_PATHS.internalPrintPending}`)
        expect(TerminalEndpoint.ADMIN_PRINT_REPRINT).toBe(`/terminal${TERMINAL_PATHS.adminPrintReprint}`)
        expect(TerminalEndpoint.BUSINESS_PRINT_PENDING).toBe(`/terminal${TERMINAL_PATHS.businessPrintPending}`)
        const routes = buildRoutes({} as TerminalRpc)
        expect(routes).toHaveLength(12)
        for (const path of Object.values(TERMINAL_PATHS)) {
            expect(routes.find((item) => item.path === path)?.guards?.length).toBe(5)
        }
    })

    it('补打与任务生成处理器透传租户和会话身份，非法入参归一为 400', async () => {
        const rpc = {} as TerminalRpc
        let reprintPayload: unknown = null
        let created: unknown = null
        rpc.taskReprint = async (tenantId, input) => {
            reprintPayload = { tenantId, ...input }
            return { isReprint: true }
        }
        rpc.taskCreate = async (tenantId, input) => {
            created = { tenantId, ...input }
            return { id: 1, isIdempotent: false }
        }
        const routes = buildRoutes(rpc)
        const reprint = routes.find((item) => item.path === TERMINAL_PATHS.adminPrintReprint)
        const mallOrder = routes.find((item) => item.path === TERMINAL_PATHS.adminMallOrderData)
        if (reprint === undefined || mallOrder === undefined) throw new Error('缺少打印路由')
        const first = await reprint.handler(makeCtx(JSON.stringify({ taskId: 5, operator: 'forged' })))
        expect(first.status).toBe(200)
        expect(reprintPayload).toEqual({ tenantId: 1, taskId: 5, operator: 'uid-admin' })
        const second = await mallOrder.handler(makeCtx(JSON.stringify({ orderId: 9 })))
        expect(second.status).toBe(200)
        expect(created).toEqual({ tenantId: 1, orderId: 9, printType: 'MALL_ORDER' })
        await expect(reprint.handler(makeCtx('{"taskId":0}'))).rejects.toMatchObject({ status: 400 })
    })

    it('Web 打印管理页、服务与菜单种子齐备且按 product:update 授权', () => {
        const meta = read('modules/miniprogram/terminal/pages/print/Print.page.ts')
        const page = read('modules/miniprogram/terminal/pages/print/PrintPage.tsx')
        const service = read('modules/miniprogram/terminal/services/terminal.service.ts')
        const seed = read('modules/miniprogram/terminal/database/seeds/0001_print_menu_seed.sql')
        expect(meta).toContain('ProductPermission.UPDATE')
        expect(page).toContain('terminalService.reprint')
        expect(page).toContain('terminalService.mallOrderData')
        expect(service).toContain("'/admin/print/reprint'")
        expect(seed).toContain("('/terminal/print', 'permission', 'product:update')")
    })
})
