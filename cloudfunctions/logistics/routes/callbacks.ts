/**
 * 物流回调路由：验签通过后按运单号/配送单号反查归属并幂等推进状态，合并轨迹摘要。
 * 复用约定：回调体经 zod 校验，落库经 rpc.callbackApply 原子完成事件登记、状态机与轨迹合并；action 使用契约端点。
 * 关键约束：应答只回执接收与幂等结果，不返回租户与运单内部标识；未命中归属或状态流转被忽略时输出 info 告警。
 */
import { createHash } from 'node:crypto'
import { callbackSchema, parseBody } from './fields'
import { callbackGuards, handleRoute, LOGISTICS_PATHS, type LogisticsRoute } from './shared'
import type { LogisticsRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { LogisticsEndpoint, type LogisticsCallbackResult } from '../../../modules/logistics/logistics.contracts'
import { okResult, type LogisticsPayload } from '../lib/response'

export function createCallbackRoutes(rpc: LogisticsRpc): readonly LogisticsRoute[] {
    return [
        {
            method: 'POST',
            path: LOGISTICS_PATHS.callback,
            guards: callbackGuards(),
            handler: async (ctx): Promise<DispatchResult<LogisticsPayload>> =>
                handleRoute(ctx.scope, LogisticsEndpoint.CALLBACK, async () => {
                    const input = parseBody(callbackSchema, ctx.request)
                    const rawHash = createHash('sha256').update(ctx.request.rawBody).digest('hex')
                    const timestamp = ctx.request.query['timestamp'] ?? ''
                    const anchor = input.waybillNo ?? input.flashOrderNo ?? ''
                    const seed = `${anchor}:${input.status ?? ''}:${timestamp}`
                    const eventId = input.eventId ?? `auto:${createHash('sha256').update(seed).digest('hex')}`
                    const result = await rpc.callbackApply({
                        waybillNo: input.waybillNo ?? null,
                        flashOrderNo: input.flashOrderNo ?? null,
                        eventId,
                        status: input.status ?? '',
                        tracking: input.tracking ?? null,
                        rawHash,
                    })
                    if (result.ignored && result.reason === 'DELIVERY_NOT_FOUND') {
                        console.info(
                            JSON.stringify({
                                '[logistics][回调]': '未匹配到归属运单，已丢弃',
                                eventId,
                                rawHash,
                            }),
                        )
                    } else if (result.ignored && result.reason === 'TRANSITION_DENIED') {
                        console.info(
                            JSON.stringify({
                                '[logistics][回调]': '状态流转不被允许，已忽略',
                                deliveryId: result.deliveryId,
                                eventId,
                                status: result.status,
                            }),
                        )
                    }
                    const payload: LogisticsCallbackResult = {
                        received: true,
                        ignored: result.ignored,
                        isIdempotent: result.isIdempotent,
                    }
                    return okResult(ctx.scope, payload, LogisticsEndpoint.CALLBACK)
                }),
        },
    ]
}
