/**
 * 定时任务测试：校验 0081/0082 同步、timer 配置、五项任务编排与失败隔离。
 * 复用约定：内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟与部署验证。
 * 关键约束：单任务失败输出 info 摘要并继续执行后续任务，不让整批触发静默失败。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { JobsConfig } from '../cloudfunctions/jobs/lib/config'
import { createJobsRunner, JOB_TASKS, type RpcCaller } from '../cloudfunctions/jobs'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const CONFIG: JobsConfig = {
    envId: 'env-test',
    region: null,
    apiKey: 'key-test',
    accessKey: 'key-test',
    tenantId: 1,
    internalKey: null,
    allowedCidrs: null,
}

describe('定时任务配置与数据模型', () => {
    it('0081/0132 与 0082/0133 逐字同步，四表 FORCE RLS 与幂等唯一键完整', () => {
        const domain = read('modules/miniprogram/terminal/database/schema/0081_terminal_ext_domain.sql')
        const rpc = read('modules/miniprogram/terminal/database/schema/0082_terminal_ext_rpc.sql')
        expect(domain).toBe(read('modules/miniprogram/terminal/database/migrations/0132_terminal_ext_domain.sql'))
        expect(rpc).toBe(read('modules/miniprogram/terminal/database/migrations/0133_terminal_ext_rpc.sql'))
        expect(domain).toContain('CONSTRAINT uq_offline_draft UNIQUE (tenant_id, client_event_id)')
        expect(domain).toContain('CONSTRAINT uq_takeout_order UNIQUE (tenant_id, channel_code, external_order_no)')
        expect(domain).toContain("EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl)")
        expect(read('cloudfunctions/jobs/function.config.ts')).toContain("type: 'http'")
        expect(read('cloudfunctions/jobs/function.config.ts')).toContain('JOBS_INTERNAL_KEY')
        expect(read('cloudfunctions/jobs/index.ts')).toContain("path: '/internal/run'")
    })
})

describe('定时任务执行器', () => {
    it('每日按固定顺序执行五项任务并透传租户与日期参数', async () => {
        const calls: Array<{ fn: string; args: Record<string, unknown> }> = []
        const call: RpcCaller = async (fn, args) => {
            calls.push({ fn, args })
            return { ok: true }
        }
        const result = await createJobsRunner(call, CONFIG)()
        expect(result.results).toHaveLength(5)
        expect(result.results.every((item) => item.ok)).toBe(true)
        expect(calls.map((item) => item.fn)).toEqual(JOB_TASKS.map((task) => task.fn))
        expect(calls[0]?.args['p_tenant_id']).toBe(1)
        expect(typeof calls[0]?.args['p_date']).toBe('string')
        expect(calls[1]?.args['p_horizon_days']).toBe(7)
    })

    it('单任务失败输出 info 摘要并继续执行后续任务', async () => {
        const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined)
        try {
            const calls: string[] = []
            const call: RpcCaller = async (fn) => {
                calls.push(fn)
                if (fn === 'member_point_expire') throw new Error('存储异常')
                return { ok: true }
            }
            const result = await createJobsRunner(call, CONFIG)()
            expect(calls).toHaveLength(5)
            expect(result.results.find((item) => item.name === 'memberPointExpire')).toEqual({
                name: 'memberPointExpire', ok: false, reason: '存储异常',
            })
            expect(result.results.filter((item) => item.ok)).toHaveLength(4)
            expect(infoSpy).toHaveBeenCalled()
        } finally {
            infoSpy.mockRestore()
        }
    })
})
