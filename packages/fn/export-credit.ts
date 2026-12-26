/**
 * 导出积分扣减编排：为导出等高成本操作预留、提交与回滚积分。
 * 复用约定：复用 CreditClient，与订单创建积分编排同口径，幂等键由事件类型、操作者与请求指纹派生。
 * 关键约束：余额不足直接拒绝；积分服务不可用时输出 info 摘要并按既有计费口径放行；提交或回滚失败留痕待对账。
 */
import { createHash } from 'node:crypto'
import { CreditInsufficientError, type CreditClient } from './credit-client'

export interface ExportCreditOptions {
    readonly credit: CreditClient | null
    readonly eventType: string
    readonly operator: string
    readonly fingerprint: string
    readonly action: string
}

function summarize(error: unknown): string {
    const message = error instanceof Error ? error.message : '未知异常'
    return message.length > 200 ? message.slice(0, 200) : message
}

export function buildExportIdempotencyKey(eventType: string, operator: string, fingerprint: string): string {
    const digest = createHash('sha256').update(fingerprint, 'utf8').digest('hex').slice(0, 32)
    return `${eventType}:${operator}:${digest}`
}

export async function runWithExportCredit<T>(
    options: ExportCreditOptions,
    run: () => Promise<T>,
): Promise<T> {
    const { credit, eventType, operator, fingerprint, action } = options
    if (credit === null || !credit.enabled) return run()
    const idempotencyKey = buildExportIdempotencyKey(eventType, operator, fingerprint)
    let isReserved = false
    try {
        const result = await credit.reserve({ eventType, units: 1, idempotencyKey })
        isReserved = result !== null && result.status === 'AUTH'
    } catch (error) {
        if (error instanceof CreditInsufficientError) throw error
        console.info(
            JSON.stringify({
                '[credit][导出]': '积分服务不可用，按既有计费策略放行',
                action,
                reason: summarize(error),
            }),
        )
    }
    try {
        const data = await run()
        if (isReserved) {
            try {
                await credit.commit(idempotencyKey)
            } catch (error) {
                console.info(
                    JSON.stringify({
                        '[credit][导出]': '导出积分提交失败，预留保持冻结待对账',
                        action,
                        idempotencyKey,
                        reason: summarize(error),
                    }),
                )
            }
        }
        return data
    } catch (error) {
        if (isReserved) {
            try {
                await credit.rollback(idempotencyKey)
            } catch (rollbackError) {
                console.info(
                    JSON.stringify({
                        '[credit][导出]': '导出失败且积分回滚失败',
                        action,
                        idempotencyKey,
                        reason: summarize(rollbackError),
                    }),
                )
            }
        }
        throw error
    }
}
