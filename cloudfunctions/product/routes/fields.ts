/**
 * 请求字段校验：以 zod schema 声明商品端点入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：图片地址仅允许 http/https，SKU 编码限定字符集，分页上限固定；错误文案为中文且不回显原始值。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { ProductRequestError } from '../lib/response'

const imageUrl = z
    .string()
    .trim()
    .max(512)
    .refine((value) => /^https?:\/\//iu.test(value), '图片地址仅支持 http/https 协议')
const nullableImage = z
    .union([z.literal(''), imageUrl])
    .nullable()
    .optional()
const nullableText = (max: number) => z.string().trim().max(max).nullable().optional()
const nullableCode = z
    .union([z.literal(''), z.string().trim().min(1).max(64)])
    .nullable()
    .optional()
const statusValue = z.union([z.literal(0), z.literal(1)])
const jsonObjectString = z
    .string()
    .trim()
    .min(1)
    .max(512)
    .refine((value) => {
        try {
            const parsed: unknown = JSON.parse(value)
            return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
        } catch {
            return false
        }
    }, '规格值须为 JSON 对象字符串')

export const idOnlySchema = z.object({
    id: z.number().int().positive(),
})

export const categoryUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    parentId: z.number().int().positive().nullable().optional(),
    name: z.string().trim().min(1, '分类名称不能为空').max(128),
    image: nullableImage,
    sort: z.number().int().min(0).max(999999).optional(),
    status: statusValue.optional(),
})

export const brandListSchema = z.object({
    keyword: z.string().trim().max(100).optional(),
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})

export const brandUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    name: z.string().trim().min(1, '品牌名称不能为空').max(128),
    image: nullableImage,
    description: nullableText(256),
    sort: z.number().int().min(0).max(999999).optional(),
    status: statusValue.optional(),
})

export const attributeGroupListSchema = z.object({
    keyword: z.string().trim().max(100).optional(),
})

export const attributeGroupUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    name: z.string().trim().min(1, '属性分组名称不能为空').max(128),
    sort: z.number().int().min(0).max(999999).optional(),
    status: statusValue.optional(),
    remark: nullableText(255),
})

export const attributeListSchema = z.object({
    groupId: z.number().int().positive().nullable().optional(),
    keyword: z.string().trim().max(100).optional(),
    status: statusValue.optional(),
})

export const attributeUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    groupId: z.number().int().positive(),
    name: z.string().trim().min(1, '属性名称不能为空').max(128),
    inputType: z.enum(['input', 'single', 'multi']).optional(),
    isRequired: z.boolean().optional(),
    sort: z.number().int().min(0).max(999999).optional(),
    status: statusValue.optional(),
    remark: nullableText(255),
})

export const attributeValueUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    attributeId: z.number().int().positive(),
    value: z.string().trim().min(1, '预设值不能为空').max(256),
    sort: z.number().int().min(0).max(999999).optional(),
    status: statusValue.optional(),
})

export const categoryAttributeListSchema = z.object({
    categoryId: z.number().int().positive(),
})

export const categoryAttributeUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    categoryId: z.number().int().positive(),
    attributeId: z.number().int().positive(),
    isRequired: z.boolean().optional(),
    sort: z.number().int().min(0).max(999999).optional(),
})

export const productListSchema = z.object({
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
    keyword: z.string().trim().max(100).optional(),
    categoryId: z.number().int().positive().nullable().optional(),
    brandId: z.number().int().positive().nullable().optional(),
    status: z.union([z.literal(-1), z.literal(0), z.literal(1)]).optional(),
    sortBy: z.enum(['sort', 'suggestPrice', 'createdAt', 'title']).optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
})

export const productUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    title: z.string().trim().min(1, '商品标题不能为空').max(256),
    categoryId: z.number().int().positive().nullable().optional(),
    brandId: z.number().int().positive().nullable().optional(),
    code: nullableCode,
    summary: nullableText(256),
    details: nullableText(10000),
    suggestPrice: z.number().min(0, '建议售价不能为负').max(99999999.99).optional(),
    hasSku: z.boolean().optional(),
    cover: nullableImage,
    images: z.array(imageUrl).max(20).optional(),
    sort: z.number().int().min(0).max(999999).optional(),
    status: statusValue.optional(),
    aftersaleTemplateId: z.number().int().positive().nullable().optional(),
    skus: z
        .array(
            z.object({
                id: z.number().int().positive().optional(),
                specName: z.string().trim().min(1, '规格名称不能为空').max(256),
                specValue: jsonObjectString,
                price: z.number().min(0, 'SKU 价格不能为负').max(99999999.99),
                stock: z.number().int().min(0, '库存不能为负').max(999999999),
                code: z
                    .union([
                        z.literal(''),
                        z
                            .string()
                            .trim()
                            .min(1)
                            .max(64)
                            .regex(/^[A-Za-z0-9_-]+$/u, 'SKU 编码仅支持字母、数字、下划线和连字符'),
                    ])
                    .nullable()
                    .optional(),
                image: nullableImage,
            }),
        )
        .max(100, '单次最多保存 100 个 SKU')
        .optional(),
    attributes: z
        .array(
            z.object({
                attributeId: z.number().int().positive(),
                value: z.string().trim().min(1).max(256),
            }),
        )
        .max(100, '单次最多设置 100 个属性值')
        .optional(),
})

export const productStatusSchema = z.object({
    id: z.number().int().positive(),
    status: statusValue,
})

export const productPriceLogsSchema = z.object({
    id: z.number().int().positive().optional(),
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})

export const productAttributeSetSchema = z.object({
    id: z.number().int().positive(),
    items: z
        .array(
            z.object({
                attributeId: z.number().int().positive(),
                value: z.string().trim().min(1).max(256),
            }),
        )
        .max(100),
})

export const stockLookupSchema = z
    .object({
        skuId: z.number().int().positive().optional(),
        code: z.string().trim().min(1).max(64).optional(),
    })
    .refine((data) => data.skuId !== undefined || data.code !== undefined, {
        message: 'skuId 与 code 至少提供一个',
    })

export const stockLogsSchema = z.object({
    skuId: z.number().int().positive().nullable().optional(),
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})

export const stockInSchema = z.object({
    skuId: z.number().int().positive(),
    quantity: z.number().int().min(1, '入库数量必须大于 0').max(999999),
    remark: nullableText(255),
})

export const stockAdjustSchema = z.object({
    skuId: z.number().int().positive(),
    quantity: z
        .number()
        .int()
        .min(-999999)
        .max(999999)
        .refine((value) => value !== 0, '调整数量不能为 0'),
    remark: nullableText(255),
})

export const stockDeductSchema = z.object({
    skuId: z.number().int().positive(),
    quantity: z.number().int().min(1, '扣减数量必须大于 0').max(999999),
    refId: z.string().trim().min(1, '关联单号不能为空').max(64),
})

export const stockRollbackSchema = z.object({
    refId: z.string().trim().min(1, '关联单号不能为空').max(64),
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
    throw new ProductRequestError(
        400,
        'PARAMS_INVALID',
        field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法',
    )
}

/** SKU 模板规格组 */
const specGroupSchema = z.object({
    name: z.string().trim().min(1, '规格名称不能为空').max(64),
    values: z
        .array(z.string().trim().min(1, '规格值不能为空').max(256))
        .min(1, '至少需要一个规格值')
        .max(50)
        .refine((values) => new Set(values).size === values.length, '规格值不能重复'),
})

/** SKU 规格模板写入入参 */
export const skuTemplateUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    name: z.string().trim().min(1, '模板名称不能为空').max(64),
    specs: z
        .array(specGroupSchema)
        .min(1, '至少需要一条规格')
        .max(20, '规格组不能超过 20 个')
        .refine((groups) => new Set(groups.map((group) => group.name)).size === groups.length, '规格名称不能重复'),
    sort: z.number().int().min(0).max(999999).optional(),
})

/** 售后模板列表查询 */
export const aftersaleTemplateListSchema = z.object({
    keyword: z.string().trim().max(100).optional(),
})

/** 售后模板写入入参（正文为 Markdown 原文） */
export const aftersaleTemplateUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    title: z.string().trim().min(1, '模板标题不能为空').max(128),
    content: z.string().min(1, '模板正文不能为空').max(50000),
    sort: z.number().int().min(0).max(999999).optional(),
    status: statusValue.optional(),
})
