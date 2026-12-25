/**
 * 请求字段校验：以 zod schema 声明内容端点入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：状态与可见性限定枚举值，分页上限固定；错误文案为中文且不回显原始值。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import {
    ALLOWED_IMAGE_MIMES,
    MAX_PRESIGN_EXPIRY_SECONDS,
    MAX_UPLOAD_BYTES,
    POST_TYPE_KEY_PATTERN,
} from '@packages/contracts'
import { POST_TYPE_REGISTRY } from '@packages/register/post-types'
import { ContentRequestError } from '../lib/response'

const nonEmpty = z.string().min(1)
const postType = z
    .string()
    .regex(new RegExp(POST_TYPE_KEY_PATTERN), '内容类型格式不合法')
    .refine((value) => POST_TYPE_REGISTRY.has(value), '内容类型未注册')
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
    page: z.number().int().min(1).default(1),
    pageSize: z.number().int().min(1).max(100).default(100),
})
export const adminGetSchema = z.object({ publicId: nonEmpty })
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
})
export const termIdSchema = z.object({ id: z.number().int().positive() })
export const mediaListSchema = z.object({
    limit: z.number().int().min(1).max(100).default(20),
    offset: z.number().int().min(0).default(0),
    mimeType: z.string().max(100).optional(),
    uploadedBy: z.string().max(128).optional(),
})
export const mediaIdSchema = z.object({ id: z.number().int().positive() })
export const mediaPresignSchema = z.object({
    fileName: z.string().min(1).max(200),
    md5: z.string().regex(/^[0-9a-f]{32}$/u, 'md5 格式不合法'),
    mimeType: z.enum(ALLOWED_IMAGE_MIMES),
    sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
})
export const mediaConfirmSchema = z.object({
    fileKey: z.string().min(1).max(512),
    originalName: z.string().min(1).max(200),
    sizeBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES),
    mimeType: z.enum(ALLOWED_IMAGE_MIMES),
    width: z.number().int().min(0).default(0),
    height: z.number().int().min(0).default(0),
})
export const mediaSignSchema = z.object({
    id: z.number().int().positive(),
    expiresInSeconds: z.number().int().positive().max(MAX_PRESIGN_EXPIRY_SECONDS).optional(),
})
export const mediaRelationsSchema = z.object({ id: z.number().int().positive() })
export const mediaUpdateSchema = z.object({
    id: z.number().int().positive(),
    title: z.string().min(1).max(200),
})
const menuPath = z
    .string()
    .min(1)
    .max(200)
    .refine((value) => value === '/' || /^\/[A-Za-z0-9\-_/]*$/u.test(value), '菜单路径不合法')
export const menuUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    title: nonEmpty.max(100),
    path: menuPath,
    permission: z.string().max(100).optional(),
    icon: z.string().max(100).optional(),
    groupKey: nonEmpty.max(100),
    groupTitle: nonEmpty.max(100),
    groupOrder: z.number().int().min(0).default(0),
    order: z.number().int().min(0).default(0),
    parentId: z.number().int().positive().nullable().optional(),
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
    throw new ContentRequestError(
        400,
        'PARAMS_INVALID',
        field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法',
    )
}
