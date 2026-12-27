/**
 * 阶段 4 全链路验收测试：核对收银、桌台、打印、外向屏/离线/同步/外卖云端底座、jobs 与验收单。
 * 复用约定：以 SQL 源码、契约端点与验收单静态断言为主，不连接数据库；真实行为由线上冒烟验证。
 * 关键约束：M4 门禁因硬件真机、timer 触发器与压测未通过，验收单须如实给出灰度结论。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { JOB_TASKS } from '../cloudfunctions/jobs'
import { OrderEndpoint } from '../cloudfunctions/order/order.contracts'
import { TerminalEndpoint } from '../cloudfunctions/terminal/terminal.contracts'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('阶段 4 全链路验收', () => {
    it('收银台应付试算与超限二次授权闭环齐全', () => {
        const sql = read('modules/mall/order/database/schema/0076_pos_rpc.sql')
        expect(OrderEndpoint.POS_CHECKOUT_PREVIEW).toBe('/order/pos/checkout/preview')
        expect(OrderEndpoint.POS_AUTHORIZATION_DECIDE).toBe('/order/pos/authorization/decide')
        expect(sql).toContain('AUTHORIZATION_REQUIRED')
        expect(sql).toContain('v_round_applied := LEAST(v_round, v_after_order % 100)')
        expect(sql).toContain("v_role NOT IN ('tenant_owner', 'platform_admin')")
        expect(read('modules/mall/order/pages/pos/PosPage.tsx')).toContain('服务端试算')
    })

    it('桌台开台、加菜、合单、清台与预约闭环齐全', () => {
        const sql = read('modules/mall/order/database/schema/0078_table_rpc.sql')
        expect(OrderEndpoint.TABLES_ADD_ITEMS).toBe('/order/tables/add-items')
        expect(OrderEndpoint.TABLES_CLEAR).toBe('/order/tables/clear')
        expect(sql).toContain('public.inventory_stock_deduct(')
        expect(sql).toContain('v_order_status IN (1, 5)')
        expect(sql).toContain("v_main.table_id IS DISTINCT FROM v_child.table_id")
        expect(read('modules/mall/order/pages/tables/TablesPage.tsx')).toContain('tableService.merge')
    })

    it('打印任务幂等、内容快照脱敏与补打审计齐全', () => {
        const domain = read('modules/miniprogram/terminal/database/schema/0079_print_domain.sql')
        const rpc = read('modules/miniprogram/terminal/database/schema/0080_print_rpc.sql')
        expect(TerminalEndpoint.INTERNAL_PRINT_PENDING).toBe('/terminal/internal/print/pending')
        expect(TerminalEndpoint.ADMIN_PRINT_REPRINT).toBe('/terminal/admin/print/reprint')
        expect(domain).toContain('CONSTRAINT uq_print_task UNIQUE (tenant_id, order_id, print_type)')
        expect(domain).toContain('CREATE TABLE IF NOT EXISTS cbos.print_task_record')
        expect(rpc).toContain("CASE WHEN v_print_type = 'MALL_ORDER' THEN v_order.receiver_phone ELSE '' END")
        expect(rpc).toContain('is_reprint')
    })

    it('外向屏、离线降级、分级同步与外卖云端底座齐全', () => {
        const domain = read('modules/miniprogram/terminal/database/schema/0081_terminal_ext_domain.sql')
        const rpc = read('modules/miniprogram/terminal/database/schema/0082_terminal_ext_rpc.sql')
        expect(domain).toContain('CONSTRAINT uq_offline_draft UNIQUE (tenant_id, client_event_id)')
        expect(domain).toContain('CONSTRAINT uq_takeout_order UNIQUE (tenant_id, channel_code, external_order_no)')
        expect(domain).toContain("sync_level IN ('STRONG', 'DELAYED', 'READONLY')")
        expect(rpc).toContain('public.display_bind_state')
        expect(rpc).toContain('public.offline_draft_resolve')
        expect(rpc).toContain('public.sync_event_push')
        expect(rpc).toContain('public.takeout_order_import')
    })

    it('jobs 五项定时任务与失败隔离编排齐全', () => {
        expect(JOB_TASKS.map((task) => task.fn)).toEqual([
            'daily_stats_snapshot',
            'forecast_snapshot_generate',
            'member_point_expire',
            'coupon_expire',
            'offline_draft_list',
        ])
        const source = read('cloudfunctions/jobs/index.ts')
        expect(source).toContain("console.info(JSON.stringify({ '[Jobs]': 'task_failed'")
        expect(source).toContain("console.info(JSON.stringify({ '[Jobs]': 'summary'")
        expect(read('cloudfunctions/jobs/function.config.ts')).toContain("type: 'http'")
        expect(read('cloudfunctions/jobs/function.config.ts')).toContain('JOBS_INTERNAL_KEY')
    })

    it('本阶段全部租户表启用 FORCE RLS 且关键端点具备守卫', () => {
        for (const file of [
            'modules/mall/order/database/schema/0075_pos_domain.sql',
            'modules/mall/order/database/schema/0077_table_domain.sql',
            'modules/miniprogram/terminal/database/schema/0079_print_domain.sql',
            'modules/miniprogram/terminal/database/schema/0081_terminal_ext_domain.sql',
        ]) {
            expect(read(file)).toContain('FORCE ROW LEVEL SECURITY')
        }
        expect(read('cloudfunctions/terminal/middleware/guards.ts')).toContain('TERMINAL_INTERNAL_KEY')
        expect(read('cloudfunctions/order/routes/pos.ts')).toContain('writeGuards()')
        expect(read('cloudfunctions/order/routes/tables.ts')).toContain('writeGuards()')
    })

    it('阶段 4 验收单覆盖 4.1–4.9、M4 门禁、遗留项与灰度结论', () => {
        const doc = read('docs/acceptance-stage4.md')
        expect(doc).toContain('# 阶段 4 验收单')
        for (let index = 1; index <= 9; index += 1) {
            expect(doc).toContain(`| 4.${index} |`)
        }
        expect(doc).toContain('## 5. M4 门禁核对')
        expect(doc).toContain('## 7. 遗留项与阻塞')
        expect(doc).toContain('仅可灰度，不得全量上线')
        expect(doc).toContain('CBF 环境不支持 timer 触发器')
    })
})
