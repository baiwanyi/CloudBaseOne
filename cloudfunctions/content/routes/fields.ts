/**
 * 请求字段校验：以 zod schema 声明内容端点入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：状态与可见性限定枚举值，分页上限固定；错误文案为中文且不回显原始值。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { ContentRequestError } from '../lib/response'

const nonEmpty = z.string().min(1)
const postType = z.enum(['post', 'page', 'revision'])
const status = z.enum(['draft', 'published', 'trash'])
const visibility = z.enum(['public', 'private'])

export const tenantSchema = z.object({ tenantId: nonEmpty })
export const listSchema = z.object({
    postType: postType.default('post'),
    limit: z.number().int().min(1).max(100).default(20),
    offset: z.number().int().min(0).default(0),
})
export const detailSchema = z.object({
    postType: postType.default('post'),
    slug: nonEmpty,
})
export const adminListSchema = listSchema.extend({
    status: status.optional(),
})
export const adminGetSchema = z.object({ id: z.number().int().positive() })
export const upsertSchema = z.object({
    id: z.number().int().positive().optional(),
    postType: postType.default('post'),
    slug: nonEmpty,
    title: nonEmpty,
    content: z.string().default(''),
    excerpt: z.string().default(''),
    status: status.default('draft'),
    visibility: visibility.default('public'),
})
export const idSchema = z.object({ id: z.number().int().positive() })
export const publishSchema = z.object({
    id: z.number().int().positive(),
    status: z.enum(['draft', 'published']),
})
export const termsSchema = z.object({
    taxonomy: z.string().min(1).default('category'),
})

/** 解析请求体并按 schema 校验，首个非法字段归一为 400 */
export function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new ContentRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}
