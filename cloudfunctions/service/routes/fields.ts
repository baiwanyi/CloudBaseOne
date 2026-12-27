/**
 * 服务接口字段校验：以 zod schema 声明通知与文件入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：错误文案为中文且不回显原始值；模板标识、文件地址与分页上限固定。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { ALLOWED_MEDIA_EXTENSIONS, ALLOWED_MEDIA_MIMES } from '@packages/contracts'
import { ServiceRequestError } from '../lib/response'

export const templateUpsertSchema = z.object({
    templateKey: z.string().trim().regex(/^[a-z0-9_.-]{2,64}$/u, '模板标识不合法'),
    title: z.string().trim().min(1, '模板标题不能为空').max(128),
    channel: z.enum(['SUBSCRIBE', 'IN_APP']).optional(),
    providerTemplateId: z.string().trim().max(128).nullable().optional(),
    content: z.string().max(4000).optional(),
    enabled: z.boolean().optional(),
})

export const recordListSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    status: z.enum(['PENDING', 'SENT', 'FAILED']).optional(),
    keyword: z.string().trim().max(64).optional(),
})

export const recordIdSchema = z.object({ id: z.number().int().positive() })
export const dispatchSchema = z.object({ limit: z.number().int().min(1).max(100).default(20) })

export const internalNotifySendSchema = z.object({
    bizKey: z.string().trim().regex(/^[A-Za-z0-9_.:-]{1,96}$/u, '业务幂等键不合法'),
    templateKey: z.string().trim().regex(/^[a-z0-9_.-]{2,64}$/u, '模板标识不合法'),
    recipient: z.string().trim().regex(/^[A-Za-z0-9_-]{1,64}$/u, '接收人不合法'),
    payload: z.record(z.string(), z.unknown()).optional(),
})

export const fileModuleSchema = z.enum(['avatar', 'product', 'doc', 'attachment'])

export const fileListSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    module: fileModuleSchema.optional(),
    keyword: z.string().trim().max(64).optional(),
})

export const fileRecordSchema = z.object({
    fileName: z.string().trim().min(1, '文件名不能为空').max(255),
    storageName: z.string().trim().max(255).optional(),
    mimeType: z.enum(ALLOWED_MEDIA_MIMES),
    sizeBytes: z.number().int().min(0).max(104857600),
    fileUrl: z.string().trim().max(1024).regex(/^https?:\/\/[^\s]+$/u, '文件地址必须为 http/https'),
    storagePath: z.string().trim().regex(/^(?!.*\.\.)[A-Za-z0-9_./-]{1,255}$/u, '存储路径不合法'),
    md5: z.string().trim().max(64).nullable().optional(),
    module: fileModuleSchema.optional(),
})

export const fileUploadTokenSchema = z.object({
    module: fileModuleSchema,
    md5: z.string().trim().regex(/^[a-fA-F0-9]{32}$/u, '文件摘要不合法').transform((value) => value.toLowerCase()),
    ext: z.enum(ALLOWED_MEDIA_EXTENSIONS),
})

export const fileSignedUrlSchema = z.object({
    id: z.number().int().positive(),
    expiresInSeconds: z.number().int().min(60).max(900).optional(),
})

export function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new ServiceRequestError(
        400,
        'PARAMS_INVALID',
        field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法',
    )
}
