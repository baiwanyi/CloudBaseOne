/**
 * 场景值分销与接龙收款接口字段校验：以 zod schema 声明入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：错误文案为中文且不回显原始值；分页上限固定。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { MAX_AMOUNT_CENTS } from '@packages/shared-utils/amount'
import { SceneRequestError } from '../lib/response'

/** 场景商品列表查询 */
export const sceneProductListSchema = z.object({
    sceneId: z.number().int().positive().nullable().optional(),
})

/** 场景商品写入入参 */
export const sceneProductUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    sceneId: z.number().int().positive(),
    spuId: z.number().int().positive(),
    priceCents: z.number().int().min(0, '场景价不能为负').max(MAX_AMOUNT_CENTS, '场景价超出范围'),
    isRecommend: z.boolean().optional(),
    recommendSort: z.number().int().min(0).max(999999).optional(),
    stock: z.number().int().min(0).max(999999999).optional(),
})

/** 主键入参 */
export const idOnlySchema = z.object({ id: z.number().int().positive() })

/** 解析请求体并按 schema 校验，首个非法字段归一为 400 */
export function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new SceneRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}
