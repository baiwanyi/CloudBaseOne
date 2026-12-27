/**
 * 终端打印路由：打印任务生成/拉取/回执、设备与模板管理、补打与商城订单打印数据。
 * 复用约定：入参经 zod 校验，数据经 TerminalRpc；内部面经内部密钥，管理面按 product:update。
 * 关键约束：打印内容快照与补打审计由服务端生成，设备密钥仅向内部终端任务下发。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { adminGuards, handleRoute, internalGuards, TERMINAL_PATHS, type TerminalRoute } from './shared'
import type { TerminalRpc } from '../lib/rpc'
import { TerminalEndpoint } from '../../../modules/terminal/terminal.contracts'
import { TerminalRequestError, okResult, type TerminalPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const taskCreateSchema = z.object({
    orderId: z.number().int().positive(),
    printType: z.enum(['RECEIPT', 'CUP_LABEL', 'MALL_ORDER']).default('RECEIPT'),
    storeId: z.number().int().positive().nullable().optional(),
})
const pendingSchema = z.object({ limit: z.number().int().min(1).max(100).default(20) })
const reportSchema = z.object({
    taskId: z.number().int().positive(),
    success: z.boolean(),
    deviceResult: z.string().trim().max(256).optional(),
})
const printerListSchema = z.object({ storeId: z.number().int().positive().nullable().optional() })
const printerUpsertSchema = z.object({
    storeId: z.number().int().positive(),
    name: z.string().trim().min(1).max(64),
    protocol: z.enum(['TCP_9100', 'BLE']).default('TCP_9100'),
    deviceKey: z.string().trim().max(128).optional(),
    status: z.union([z.literal(0), z.literal(1)]).optional(),
})
const templateUpsertSchema = z.object({
    code: z.string().trim().regex(/^[A-Za-z0-9_-]{2,32}$/u),
    name: z.string().trim().min(1).max(64),
    printType: z.enum(['RECEIPT', 'CUP_LABEL', 'MALL_ORDER']),
    content: z.string().trim().min(1).max(4000),
    version: z.number().int().min(1).max(10000).optional(),
})
const reprintSchema = z.object({ taskId: z.number().int().positive() })

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new TerminalRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}

export function createPrintRoutes(rpc: TerminalRpc): readonly TerminalRoute[] {
    return [
        {
            method: 'POST',
            path: TERMINAL_PATHS.internalPrintCreateTask,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> =>
                handleRoute(ctx.scope, TerminalEndpoint.INTERNAL_PRINT_CREATE_TASK, async () => {
                    const input = parseBody(taskCreateSchema, ctx.request)
                    const data = await rpc.taskCreate(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, TerminalEndpoint.INTERNAL_PRINT_CREATE_TASK)
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_PATHS.internalPrintPending,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> =>
                handleRoute(ctx.scope, TerminalEndpoint.INTERNAL_PRINT_PENDING, async () => {
                    const { limit } = parseBody(pendingSchema, ctx.request)
                    const data = await rpc.taskPending(requireTenant(ctx.scope), limit)
                    return okResult(ctx.scope, data, TerminalEndpoint.INTERNAL_PRINT_PENDING)
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_PATHS.internalPrintReport,
            guards: internalGuards(),
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> =>
                handleRoute(ctx.scope, TerminalEndpoint.INTERNAL_PRINT_REPORT, async () => {
                    const input = parseBody(reportSchema, ctx.request)
                    const data = await rpc.taskReport(requireTenant(ctx.scope), {
                        ...input,
                        operator: ctx.scope.operator ?? 'internal',
                    })
                    return okResult(ctx.scope, data, TerminalEndpoint.INTERNAL_PRINT_REPORT)
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_PATHS.adminPrinterList,
            guards: adminGuards(),
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> =>
                handleRoute(ctx.scope, TerminalEndpoint.ADMIN_PRINTER_LIST, async () => {
                    const { storeId } = parseBody(printerListSchema, ctx.request)
                    const data = await rpc.printerList(requireTenant(ctx.scope), storeId ?? null)
                    return okResult(ctx.scope, data, TerminalEndpoint.ADMIN_PRINTER_LIST)
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_PATHS.adminPrinterUpsert,
            guards: adminGuards(),
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> =>
                handleRoute(ctx.scope, TerminalEndpoint.ADMIN_PRINTER_UPSERT, async () => {
                    const input = parseBody(printerUpsertSchema, ctx.request)
                    const data = await rpc.printerUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, TerminalEndpoint.ADMIN_PRINTER_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_PATHS.adminTemplatesList,
            guards: adminGuards(),
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> =>
                handleRoute(ctx.scope, TerminalEndpoint.ADMIN_TEMPLATES_LIST, async () => {
                    const data = await rpc.templateList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, TerminalEndpoint.ADMIN_TEMPLATES_LIST)
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_PATHS.adminTemplatesUpsert,
            guards: adminGuards(),
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> =>
                handleRoute(ctx.scope, TerminalEndpoint.ADMIN_TEMPLATES_UPSERT, async () => {
                    const input = parseBody(templateUpsertSchema, ctx.request)
                    const data = await rpc.templateUpsert(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, TerminalEndpoint.ADMIN_TEMPLATES_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_PATHS.adminPrintReprint,
            guards: adminGuards(),
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> =>
                handleRoute(ctx.scope, TerminalEndpoint.ADMIN_PRINT_REPRINT, async () => {
                    const input = parseBody(reprintSchema, ctx.request)
                    const data = await rpc.taskReprint(requireTenant(ctx.scope), {
                        ...input,
                        operator: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, TerminalEndpoint.ADMIN_PRINT_REPRINT)
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_PATHS.adminMallOrderData,
            guards: adminGuards(),
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> =>
                handleRoute(ctx.scope, TerminalEndpoint.ADMIN_MALL_ORDER_DATA, async () => {
                    const input = parseBody(taskCreateSchema.extend({ printType: z.literal('MALL_ORDER').default('MALL_ORDER') }), ctx.request)
                    const task = await rpc.taskCreate(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, task, TerminalEndpoint.ADMIN_MALL_ORDER_DATA)
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_PATHS.businessPrintPending,
            guards: adminGuards(),
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> =>
                handleRoute(ctx.scope, TerminalEndpoint.BUSINESS_PRINT_PENDING, async () => {
                    const { limit } = parseBody(pendingSchema, ctx.request)
                    const data = await rpc.taskPendingWithScope(requireTenant(ctx.scope), limit)
                    return okResult(ctx.scope, data, TerminalEndpoint.BUSINESS_PRINT_PENDING)
                }),
        },
        {
            method: 'POST',
            path: TERMINAL_PATHS.businessPrintReport,
            guards: adminGuards(),
            handler: async (ctx): Promise<DispatchResult<TerminalPayload>> =>
                handleRoute(ctx.scope, TerminalEndpoint.BUSINESS_PRINT_REPORT, async () => {
                    const input = parseBody(reportSchema, ctx.request)
                    const data = await rpc.taskReport(requireTenant(ctx.scope), {
                        ...input,
                        operator: ctx.scope.uid ?? 'unknown',
                    })
                    return okResult(ctx.scope, data, TerminalEndpoint.BUSINESS_PRINT_REPORT)
                }),
        },
    ]
}
