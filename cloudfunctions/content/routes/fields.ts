/**
 * 请求字段校验：以 zod schema 声明内容端点入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：状态与可见性限定枚举值，分页上限固定；错误文案为中文且不回显原始值。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import {
    CONTENT_LIST_SORTS,
    POST_TYPE_KEY_PATTERN,
    TERM_DESCRIPTION_MAX_LENGTH,
    TERM_LIST_SORTS,
} from '@packages/contracts'
import { ContentRequestError } from '../lib/response'

const nonEmpty = z.string().min(1)
const postType = z.string().regex(new RegExp(POST_TYPE_KEY_PATTERN), '内容类型格式不合法')
const slug = z.string().regex(/^\d{1,80}$/u, '别名必须为 1-80 位纯数字')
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
    publicId: nonEmpty,
})
export const adminListSchema = z.object({
    postType: postType.default('post'),
    status: status.optional(),
    keyword: z.string().trim().max(100).optional(),
    categoryId: z.number().int().positive().optional(),
    sort: z.enum(CONTENT_LIST_SORTS).optional(),
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(100),
})
export const adminGetSchema = z.object({ publicId: nonEmpty })
export const upsertSchema = z.object({
    id: z.number().int().positive().optional(),
    postType: postType.default('post'),
    slug,
    title: nonEmpty,
    content: z.string().default(''),
    excerpt: z.string().default(''),
    termIds: z.array(z.number().int().positive()).max(100).default([]),
    thumbnail: z
        .string()
        .trim()
        .max(1024)
        .refine((value) => value === '' || /^(https?:\/\/|\/)/i.test(value), '封面地址不合法')
        .default(''),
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
    sort: z.enum(TERM_LIST_SORTS).optional(),
})
export const publicQuerySchema = z.object({
    postType: postType.default('post'),
    limit: z.number().int().min(1).max(100).default(20),
    offset: z.number().int().min(0).default(0),
    keyword: z.string().trim().min(1).max(64).optional(),
})
export const clientCommentSchema = z.object({
    publicId: z.string().trim().min(1).max(128),
    clientRequestId: z.string().trim().min(1).max(64),
    authorName: z.string().trim().max(64).optional(),
    content: z.string().trim().min(1).max(4000),
})
const termSlug = z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/u, '分类标识不合法')
export const termUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    taxonomy: nonEmpty.max(100),
    name: nonEmpty.max(100),
    slug: termSlug,
    description: z.string().trim().max(TERM_DESCRIPTION_MAX_LENGTH).default(''),
    thumbnail: z
        .string()
        .trim()
        .max(1024)
        .refine((value) => value === '' || /^(https?:\/\/|\/)/i.test(value), '缩略图地址不合法')
        .default(''),
})
export const termIdSchema = z.object({ id: z.number().int().positive() })

/** 解析请求体并按 schema 校验，首个非法字段归一为 400 */
export function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new ContentRequestError(
        400,
        'PARAMS_INVALID',
        field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法',
    )
}
