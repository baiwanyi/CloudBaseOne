/**
 * 请求字段校验：以 zod schema 声明各端点入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败经 OptionsRequestError 归一为 400。
 * 关键约束：只允许 schema 声明的字段通过，批量键数量与去重在 schema 内约束；错误文案为中文且不回显原始值。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { OPTION_LIMITS } from '../lib/constants'
import { OptionsRequestError } from '../lib/response'
import { validateBatchKeys } from '../lib/validation'

const nonEmpty = z.string().min(1)
const version = z.number().finite()

export const keySchema = z.object({ key: nonEmpty })
export const tenantSchema = z.object({ tenantId: nonEmpty })
export const createSchema = z.object({
    key: nonEmpty,
    value: nonEmpty,
    desc: z.string().optional(),
    group: z
        .string()
        .regex(/^[a-z][a-z0-9_]*$/u)
        .max(64)
        .optional(),
    valueType: z.enum(['string', 'number', 'select', 'multi_select', 'text', 'secret']).optional(),
    defaultValue: z.string().optional(),
    candidates: z.array(nonEmpty).max(50).optional(),
    encrypt: z.boolean().optional(),
    isPublic: z.boolean().optional(),
})
export const publicKeysSchema = z
    .object({
        action: z.enum(['list', 'grant', 'revoke']),
        key: z.string().trim().min(1).max(128).optional(),
    })
    .refine((input) => input.action === 'list' || input.key !== undefined, {
        path: ['key'],
        message: '放行或撤销公开时必须指定配置键',
    })
export const updateSchema = z.object({
    key: nonEmpty,
    value: z.string().optional(),
    version,
})
export const toggleSchema = z.object({
    key: nonEmpty,
    version,
})
export const historySchema = z.object({
    key: nonEmpty.optional(),
    limit: z.number().int().min(1).max(100).default(20),
    offset: z.number().int().min(0).default(0),
})
export const rollbackSchema = z.object({ historyId: z.number().int().positive() })
export const importItemSchema = z.object({
    key: nonEmpty.max(128),
    value: z.string().default(''),
    valueType: z.enum(['string', 'number', 'select', 'multi_select', 'text', 'secret']).optional(),
    group: z
        .string()
        .regex(/^[a-z][a-z0-9_]{0,63}$/u)
        .optional(),
    desc: z.string().nullable().optional(),
    defaultValue: z.string().nullable().optional(),
    candidates: z.array(z.string().min(1).max(200)).max(50).optional(),
    status: z.number().int().min(0).max(1).optional(),
    encrypt: z.boolean().optional(),
})
export const importSchema = z.object({ items: z.array(importItemSchema).min(1).max(100) })
export const testConnectionSchema = z.object({ url: z.string().trim().min(1).max(1024) })
export const batchSchema = z
    .object({
        keys: z.array(nonEmpty).min(1).max(OPTION_LIMITS.batchKeysMax),
    })
    .refine(({ keys }) => validateBatchKeys(keys) === null, { path: ['keys'], message: '批量键名存在重复或数量不合法' })
export const publicCatalogSchema = z.object({
    group: z.string().trim().min(1).max(64).optional(),
})
export const publicSchemaBodySchema = z.object({
    keys: z.array(nonEmpty.max(128)).min(1).max(OPTION_LIMITS.batchKeysMax).optional(),
})

/** 解析请求体并按 schema 校验，首个非法字段归一为 400 业务错误 */
export function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const body = parseJsonObject(request.rawBody)
    const result = schema.safeParse(body)
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new OptionsRequestError(
        400,
        'PARAMS_INVALID',
        field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法',
    )
}
