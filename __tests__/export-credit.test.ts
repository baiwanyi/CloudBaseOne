/**
 * 导出积分扣减编排测试：校验幂等键、预留/提交/回滚与余额不足拒绝。
 * 复用约定：内存 CreditClient 桩驱动，不连接网络与数据库。
 * 关键约束：余额不足拒绝导出；积分服务不可用按既有计费口径放行；导出失败回滚预留。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
    buildExportIdempotencyKey,
    CreditInsufficientError,
    CreditUnavailableError,
    runWithExportCredit,
    type CreditClient,
    type CreditReserveRequest,
} from '../packages/fn'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const OPTIONS = {
    eventType: 'export',
    operator: 'u1',
    fingerprint: '{"keyword":"订单"}',
    action: 'system/logs/export',
} as const

function makeCredit(overrides: Partial<CreditClient> = {}): CreditClient {
    return {
        enabled: true,
        reserve: async () => ({ consumptionId: 1, status: 'AUTH', isIdempotent: false }),
        commit: async () => undefined,
        rollback: async () => undefined,
        ...overrides,
    }
}

describe('导出积分扣减编排', () => {
    it('幂等键由事件类型、操作者与请求指纹哈希组成且不含明文指纹', () => {
        const key = buildExportIdempotencyKey(OPTIONS.eventType, OPTIONS.operator, OPTIONS.fingerprint)
        expect(key).toBe(buildExportIdempotencyKey(OPTIONS.eventType, OPTIONS.operator, OPTIONS.fingerprint))
        expect(key).not.toBe(buildExportIdempotencyKey(OPTIONS.eventType, OPTIONS.operator, '{}'))
        expect(key.startsWith('export:u1:')).toBe(true)
        expect(key).not.toContain('订单')
    })

    it('预留成功后提交积分，导出失败则回滚预留', async () => {
        const calls: string[] = []
        let reserved: CreditReserveRequest | null = null
        const credit = makeCredit({
            reserve: async (input) => {
                reserved = input
                calls.push('reserve')
                return { consumptionId: 1, status: 'AUTH', isIdempotent: false }
            },
            commit: async (key) => {
                calls.push(`commit:${key}`)
            },
            rollback: async (key) => {
                calls.push(`rollback:${key}`)
            },
        })
        const result = await runWithExportCredit({ ...OPTIONS, credit }, async () => 'csv')
        expect(result).toBe('csv')
        expect(reserved?.eventType).toBe('export')
        expect(reserved?.units).toBe(1)
        expect(calls).toEqual(['reserve', `commit:${reserved?.idempotencyKey}`])

        calls.length = 0
        await expect(
            runWithExportCredit({ ...OPTIONS, credit }, async () => {
                throw new Error('导出失败')
            }),
        ).rejects.toThrow('导出失败')
        expect(calls).toEqual(['reserve', `rollback:${reserved?.idempotencyKey}`])
    })

    it('余额不足拒绝执行导出，积分服务不可用时按既有计费口径放行', async () => {
        let executed = 0
        await expect(
            runWithExportCredit(
                {
                    ...OPTIONS,
                    credit: makeCredit({
                        reserve: async () => {
                            throw new CreditInsufficientError('积分不足')
                        },
                    }),
                },
                async () => {
                    executed += 1
                    return 'csv'
                },
            ),
        ).rejects.toBeInstanceOf(CreditInsufficientError)
        expect(executed).toBe(0)

        const unavailable = await runWithExportCredit(
            {
                ...OPTIONS,
                credit: makeCredit({
                    reserve: async () => {
                        throw new CreditUnavailableError('积分服务请求超时')
                    },
                }),
            },
            async () => 'csv',
        )
        expect(unavailable).toBe('csv')
        expect(await runWithExportCredit({ ...OPTIONS, credit: null }, async () => 'csv')).toBe('csv')
    })

    it('日志导出与订单导出均接入 export 积分扣减且价格目录已配置', () => {
        const logService = read('cloudfunctions/system/lib/log.service.ts')
        const systemRoutes = read('cloudfunctions/system/routes.ts')
        const orderRoutes = read('cloudfunctions/order/routes/orders.ts')
        expect(logService).toContain('runWithExportCredit(')
        expect(logService).toContain("eventType: 'export'")
        expect(systemRoutes).toContain('createCreditClient(')
        expect(systemRoutes).toContain('INSUFFICIENT_CREDIT')
        expect(orderRoutes).toContain('runWithExportCredit(')
        expect(orderRoutes).toContain("eventType: 'export'")
        expect(read('modules/mall/credit/database/schema/0037_credit_domain.sql')).toContain("('export', 1, 1000, 1)")
    })
})
