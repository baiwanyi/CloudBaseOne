/**
 * 终端打印业务路由：手动补打写独立审计，不覆盖原打印任务幂等键。
 * 复用约定：复用 print_task_reprint RPC 与 adminGuards（product:update），operator 由会话 uid 注入。
 * 关键约束：仅允许已存在的打印任务补打；补打原因与操作人写入 print_task_record(is_reprint=true)。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { adminGuards, handleRoute, TERMINAL_PATHS, type TerminalRoute } from './shared'
import type { TerminalRpc } from '../lib/rpc'
import { okResult, TerminalRequestError, type TerminalPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const reprintSchema = z.object({
    taskId: z.number().int().positive(),
    reason: z.string().trim().max(256).optional(),
})

export function createBusinessRoutes(
    rpc: Pick<TerminalRpc, 'taskReprint'>,
): readonly TerminalRoute[] {
    return [
        {
            method: 'POST',
            path: TERMINAL_PATHS.businessPrintReprint,
            guards: adminGuards(),
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> =>
                handleRoute(ctx.scope, 'business.print.reprint', async () => {
                    const result = reprintSchema.safeParse(parseJsonObject(ctx.request.rawBody))
                    if (!result.success) {
                        const field = result.error.issues[0]?.path.join('.') ?? ''
                        throw new TerminalRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
                    }
                    const data = await rpc.taskReprint(requireTenant(ctx.scope), {
                        ...result.data,
                        operator: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, 'business.print.reprint')
                }),
        },
    ]
}
