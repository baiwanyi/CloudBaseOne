/**
 * 代理商体系接口字段校验：以 zod schema 声明入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：错误文案为中文且不回显原始值；分页上限固定。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { AgentRequestError } from '../lib/response'

/** 代理商商品范围列表查询 */
export const agentScopeListSchema = z.object({
    agentId: z.number().int().positive().nullable().optional(),
})

/** 代理商商品范围写入入参 */
export const agentScopeUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    agentId: z.number().int().positive(),
    type: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    refId: z.number().int().positive().nullable().optional(),
    refCode: z.string().trim().max(64).nullable().optional(),
    commissionRate: z.number().min(0, '佣金比例不能为负').max(1, '佣金比例不能超过 1').optional(),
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
    throw new AgentRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}
