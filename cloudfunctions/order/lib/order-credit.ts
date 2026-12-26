/**
 * 订单创建积分接入：先预留积分，订单创建成功后提交，失败则回滚预留。
 * 复用约定：经 CreditClient 调用 credit 内部端点，幂等键取 order:create:{orderNo}，与订单创建同序编排。
 * 关键约束：余额不足（422 INSUFFICIENT_CREDIT）拒绝下单；积分服务未配置或不可用时放行并输出 info 告警，不阻断收银。
 */
import { CreditInsufficientError, type CreditClient } from './credit-client'
import { OrderRequestError } from './response'
import type { OrderCreateInput, OrderCreateResult } from '../../../modules/order/order.contracts'
import type { OrderRpc } from './rpc'

function summarize(error: unknown): string {
    const message = error instanceof Error ? error.message : '未知异常'
    return message.length > 200 ? message.slice(0, 200) : message
}

export async function createOrderWithCredit(
    rpc: OrderRpc,
    credit: CreditClient | null,
    tenantId: number,
    input: OrderCreateInput,
): Promise<OrderCreateResult> {
    if (credit === null || !credit.enabled) return rpc.orderCreate(tenantId, input)
    const idempotencyKey = `order:create:${input.orderNo}`
    let reservation: 'none' | 'auth' = 'none'
    try {
        const reserved = await credit.reserve({
            eventType: 'order_create',
            units: 1,
            idempotencyKey,
            refId: input.orderNo,
        })
        if (reserved !== null && reserved.status === 'AUTH') reservation = 'auth'
    } catch (error) {
        if (error instanceof CreditInsufficientError) {
            throw new OrderRequestError(
                422,
                'INSUFFICIENT_CREDIT',
                error.message.length > 0 ? error.message : '积分不足，无法创建订单',
            )
        }
        console.info(
            JSON.stringify({
                '[order][积分]': '积分服务不可用，按降级策略继续创建订单',
                orderNo: input.orderNo,
                reason: summarize(error),
            }),
        )
    }
    try {
        const data = await rpc.orderCreate(tenantId, input)
        if (reservation === 'auth') {
            try {
                await credit.commit(idempotencyKey)
            } catch (error) {
                console.info(
                    JSON.stringify({
                        '[order][积分]': '订单积分提交失败，预留保持冻结待对账',
                        orderNo: input.orderNo,
                        reason: summarize(error),
                    }),
                )
            }
        }
        return data
    } catch (error) {
        if (reservation === 'auth') {
            try {
                await credit.rollback(idempotencyKey)
            } catch (rollbackError) {
                console.info(
                    JSON.stringify({
                        '[order][积分]': '订单创建失败且积分回滚失败',
                        orderNo: input.orderNo,
                        reason: summarize(rollbackError),
                    }),
                )
            }
        }
        throw error
    }
}
