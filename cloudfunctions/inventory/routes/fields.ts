/**
 * 库存接口字段校验：以 zod schema 声明入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400；
 * 成本上限复用 @packages/shared-utils/amount 的 MAX_AMOUNT_CENTS。
 * 关键约束：错误文案为中文且不回显原始值；分页上限固定；调整原因必填。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { MAX_AMOUNT_CENTS } from '@packages/shared-utils/amount'
import { InventoryRequestError } from '../lib/response'

export const stockListSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    keyword: z.string().trim().max(64).optional(),
    lowStock: z.boolean().optional(),
    storeId: z.number().int().positive().optional(),
})

export const stockGetSchema = z.object({
    skuId: z.number().int().positive(),
    storeId: z.number().int().positive().optional(),
})

export const stockEstimateSchema = z.object({
    productSkuId: z.number().int().positive(),
    storeId: z.number().int().positive().optional(),
})

export const stockInboundSchema = z.object({
    skuId: z.number().int().positive(),
    quantity: z.number().int().min(1).max(100000),
    unitCostCents: z.number().int().min(0).max(MAX_AMOUNT_CENTS),
    supplier: z.string().trim().max(128).nullable().optional(),
    storeId: z.number().int().positive().optional(),
})

export const stockAdjustSchema = z.object({
    skuId: z.number().int().positive(),
    stockQty: z.number().int().min(0).max(10000000),
    reason: z.string().trim().min(1, '调整原因不能为空').max(256),
    storeId: z.number().int().positive().optional(),
})

export const stockLogsSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    storeId: z.number().int().positive().optional(),
    skuId: z.number().int().positive().optional(),
    type: z
        .enum(['SALE_DEDUCT', 'REFUND_RESTORE', 'CANCEL_RESTORE', 'INBOUND', 'STOCKTAKE_DIFF', 'MANUAL_ADJUST'])
        .optional(),
})

export const stockAlertsSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    storeId: z.number().int().positive().optional(),
    skuId: z.number().int().positive().optional(),
    status: z.enum(['OPEN', 'RESOLVED']).optional(),
})

export const skuOptionsSchema = z.object({
    itemType: z.enum(['PRODUCT', 'MATERIAL']).optional(),
    keyword: z.string().trim().max(64).optional(),
})

export const recipeGetSchema = z.object({
    productSkuId: z.number().int().positive(),
})

export const recipeUpsertSchema = z.object({
    productSkuId: z.number().int().positive(),
    items: z
        .array(
            z.object({
                materialSkuId: z.number().int().positive(),
                quantity: z.number().int().min(1).max(1000000000),
                unit: z.string().trim().max(16).optional(),
            }),
        )
        .min(1, '配方至少包含一项物料')
        .max(50),
})

export const recipeDeleteSchema = z.object({
    productSkuId: z.number().int().positive(),
})

export function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new InventoryRequestError(
        400,
        'PARAMS_INVALID',
        field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法',
    )
}
