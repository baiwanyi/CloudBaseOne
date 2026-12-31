/**
 * 请求字段校验：以 zod schema 声明静态站点端点入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：域名、路径与公开标识均限字符集；错误文案为中文且不回显原始值。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { ContentRequestError } from '../../lib/response'

const positiveId = z.number().int().positive()
const slug = z
    .string()
    .trim()
    .regex(/^[a-z][a-z0-9-]{1,30}$/, '站点标识不合法')
const publicId = z.string().trim().min(1).max(128)
const settingsSchema = z.record(z.string(), z.unknown()).optional()

export const siteCreateSchema = z.object({
    slug,
    name: z.string().trim().min(1).max(128),
    description: z.string().trim().max(512).nullable().optional(),
    domain: z.string().trim().max(255).nullable().optional(),
    cdnDomain: z.string().trim().max(255).nullable().optional(),
    settings: settingsSchema,
})

export const siteUpdateSchema = z.object({
    id: positiveId,
    name: z.string().trim().min(1).max(128).optional(),
    description: z.string().trim().max(512).nullable().optional(),
    domain: z.string().trim().max(255).nullable().optional(),
    cdnDomain: z.string().trim().max(255).nullable().optional(),
    domainStatus: z.enum(['pending', 'verifying', 'active', 'failed']).optional(),
    settings: settingsSchema,
})

export const siteGetSchema = z.object({
    id: positiveId.optional(),
    slug: slug.optional(),
})

export const siteDeleteSchema = z.object({
    id: positiveId,
    slug,
})

export const templateListSchema = z.object({ siteId: positiveId })

export const templateCreateSchema = z.object({
    siteId: positiveId,
    name: z.string().trim().min(1).max(64),
    version: z.string().trim().min(1).max(64),
    sizeBytes: z.number().int().min(1).max(5242880),
})

export const templateActivateSchema = z.object({ templateId: positiveId })

export const templateDeleteSchema = z.object({ templateId: positiveId })

export const contentListSchema = z.object({ siteId: positiveId })

export const contentLinkSchema = z
    .object({
        siteId: positiveId,
        publicId: publicId.optional(),
        postId: positiveId.optional(),
        path: z.string().trim().max(512).nullable().optional(),
        objectKey: z.string().trim().max(512).nullable().optional(),
    })
    .refine((value) => value.publicId !== undefined || value.postId !== undefined, '必须提供 publicId 或 postId')

export const contentUnlinkSchema = z.object({
    siteId: positiveId,
    publicId,
})

export const contentRenderSchema = z.object({
    siteId: positiveId,
    publicId,
})

export const contentPreviewSchema = z.object({
    siteId: positiveId.optional(),
    postType: z.string().trim().min(1).max(64).default('post'),
    title: z.string().max(200).default(''),
    slug: z.string().trim().max(100).default(''),
    excerpt: z.string().max(2000).default(''),
    content: z.string().max(1000000).default(''),
})

export const internalUnpublishSchema = z
    .object({
        publicId: publicId.optional(),
        postId: positiveId.optional(),
        siteId: positiveId.optional(),
    })
    .refine((value) => value.publicId !== undefined || value.postId !== undefined, '必须提供 publicId 或 postId')

export const buildListSchema = z.object({
    siteId: positiveId,
    limit: z.number().int().min(1).max(100).default(20),
})

export const buildPagesSchema = z.object({ buildId: positiveId })

export const buildPreviewSchema = z.object({ siteId: positiveId })

export const buildPublishSchema = z.object({
    siteId: positiveId,
    buildId: positiveId.optional(),
})

export const buildRollbackSchema = z.object({
    siteId: positiveId,
    buildId: positiveId,
})

export const pageCreateUploadSchema = z.object({
    siteId: positiveId,
    publicId,
    sizeBytes: z.number().int().min(1).max(5242880),
})

export const pagePublishSchema = z.object({
    siteId: positiveId,
    publicId,
    packageKey: z.string().trim().min(1).max(512),
    injectBase: z.boolean().default(false),
})

/** 解析并校验 JSON 请求体，失败抛 400 PARAMS_INVALID */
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
