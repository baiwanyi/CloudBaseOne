/**
 * 文件接口字段校验：以 zod schema 声明文件入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：错误文案为中文且不回显原始值；文件地址与分页上限固定；模块策略与大小只能落在全局白名单与上限之内。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { ALLOWED_UPLOAD_EXTENSIONS, ALLOWED_UPLOAD_MIMES, MAX_UPLOAD_BYTES } from '@packages/contracts'
import { ServiceRequestError } from '../lib/response'

export const recordIdSchema = z.object({ id: z.number().int().positive() })

export const fileModuleSchema = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/u, '文件归属模块不合法')

const modulePolicySchema = z.object({
    allowedMimes: z.array(z.enum(ALLOWED_UPLOAD_MIMES)).min(1).max(32).optional(),
    allowedExtensions: z.array(z.enum(ALLOWED_UPLOAD_EXTENSIONS)).min(1).max(32).optional(),
})

export const fileListSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    module: fileModuleSchema.optional(),
    keyword: z.string().trim().max(64).optional(),
})

export const fileRecordSchema = z.object({
    fileName: z.string().trim().min(1, '文件名不能为空').max(255),
    storageName: z.string().trim().max(255).optional(),
    mimeType: z.enum(ALLOWED_UPLOAD_MIMES),
    sizeBytes: z.number().int().min(0).max(104857600),
    fileUrl: z
        .string()
        .trim()
        .max(1024)
        .regex(/^https?:\/\/[^\s]+$/u, '文件地址必须为 http/https'),
    storagePath: z
        .string()
        .trim()
        .regex(/^(?!.*\.\.)[A-Za-z0-9_./-]{1,255}$/u, '存储路径不合法'),
    md5: z.string().trim().max(64).nullable().optional(),
    module: fileModuleSchema.optional(),
})

export const fileUploadTokenSchema = z.object({
    module: fileModuleSchema,
    md5: z
        .string()
        .trim()
        .regex(/^[a-fA-F0-9]{32}$/u, '文件摘要不合法')
        .transform((value) => value.toLowerCase()),
    ext: z.enum(ALLOWED_UPLOAD_EXTENSIONS),
    sizeBytes: z.number().int().min(0).max(104857600).optional(),
})

export const fileSignedUrlSchema = z.object({
    id: z.number().int().positive(),
    expiresInSeconds: z.number().int().min(60).max(900).optional(),
})

export const fileUploadPolicySchema = z.object({
    module: fileModuleSchema.optional(),
})

export const fileModuleUpsertSchema = z.object({
    key: fileModuleSchema,
    label: z.string().trim().min(1).max(64),
    order: z.number().int().min(0).max(10000).optional(),
    status: z.union([z.literal(0), z.literal(1)]).optional(),
    maxBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES).nullable().optional(),
    policy: modulePolicySchema.optional(),
    version: z.number().int().positive().optional(),
})

export const fileModuleDeleteSchema = z.object({ key: fileModuleSchema })

export const fileModuleSyncSchema = z.object({
    modules: z
        .array(
            z.object({
                key: fileModuleSchema,
                label: z.string().trim().min(1).max(64),
                order: z.number().int().min(0).max(10000).optional(),
                maxBytes: z.number().int().positive().max(MAX_UPLOAD_BYTES).nullable().optional(),
                policy: modulePolicySchema.optional(),
            }),
        )
        .min(1)
        .max(200),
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
