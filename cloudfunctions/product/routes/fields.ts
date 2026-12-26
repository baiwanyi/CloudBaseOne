/**
 * 请求字段校验：以 zod schema 声明商品端点入参，统一解析与错误归一。
 * 复用约定：JSON 解析取自 runtime/middleware 的 parseJsonObject，校验失败归一为 400。
 * 关键约束：图片地址仅允许 http/https，SKU 编码限定字符集，分页上限固定；错误文案为中文且不回显原始值。
 */
import { parseJsonObject } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { MALL_CHANNELS } from '@packages/shared-types/product'
import { MAX_AMOUNT_CENTS } from '@packages/shared-utils/amount'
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

export const publicIdSchema = z.object({
    publicId: z.uuid('商品公开标识不合法'),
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
    suggestPriceCents: z.number().int().min(0, '建议售价不能为负').max(MAX_AMOUNT_CENTS, '建议售价超出范围').optional(),
    hasSku: z.boolean().optional(),
    cover: nullableImage,
    images: z.array(imageUrl).max(20).optional(),
    sort: z.number().int().min(0).max(999999).optional(),
    status: statusValue.optional(),
    mallVisible: z.boolean().optional(),
    mallChannel: z.enum(MALL_CHANNELS).optional(),
    aftersaleTemplateId: z.number().int().positive().nullable().optional(),
    skus: z
        .array(
            z.object({
                id: z.number().int().positive().optional(),
                specName: z.string().trim().min(1, '规格名称不能为空').max(256),
                specValue: jsonObjectString,
                priceCents: z.number().int().min(0, 'SKU 价格不能为负').max(MAX_AMOUNT_CENTS, 'SKU 价格超出范围'),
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

export const mallHomeQuerySchema = z.object({
    channel: z.enum(['GENERAL', 'SEASONAL', 'CUSTOM']).optional(),
    keyword: z.string().trim().max(64).optional(),
    limit: z.number().int().min(1).max(50).optional(),
})

export const mallCategoryQuerySchema = z.object({
    categoryId: z.number().int().positive().optional(),
    keyword: z.string().trim().max(64).optional(),
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})

export const mallDetailSchema = z.object({
    spuId: z.number().int().positive(),
})

export const mallFreightRuleSchema = z.object({
    kind: z.enum(['FIXED', 'REGION']).optional(),
    baseFeeCents: z.number().int().min(0).max(1000000000).optional(),
    extraFeeCents: z.number().int().min(0).max(1000000000).optional(),
    freeThresholdCents: z.number().int().min(0).max(1000000000).optional(),
    regions: z.array(z.string().trim().min(1).max(64)).max(100).optional(),
})

export const mallFreightTemplateUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    name: z.string().trim().min(1).max(64),
    rule: mallFreightRuleSchema,
    status: z.union([z.literal(0), z.literal(1)]).optional(),
    isDefault: z.boolean().optional(),
})

export const mallAddressListSchema = z.object({
    customerId: z.number().int().positive(),
})

export const mallAddressUpsertSchema = z.object({
    id: z.number().int().positive().optional(),
    customerId: z.number().int().positive(),
    receiver: z.string().trim().min(1).max(64),
    phone: z.string().trim().regex(/^[0-9+\- ]{5,32}$/u, '手机号格式不合法'),
    region: z.string().trim().max(128).optional(),
    detail: z.string().trim().min(1).max(256),
    isDefault: z.boolean().optional(),
})

export const mallAddressDeleteSchema = z.object({
    customerId: z.number().int().positive(),
    id: z.number().int().positive(),
})

/** 评价审核队列查询 */
export const reviewListSchema = z.object({
    status: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
    spuId: z.number().int().positive().optional(),
    page: z.number().int().min(1).max(10000).default(1),
    pageSize: z.number().int().min(1).max(100).default(20),
})

/** 评价审核入参 */
export const reviewAuditSchema = z.object({
    id: z.number().int().positive(),
    status: z.union([z.literal(1), z.literal(2)]),
})

/** 商家回复入参 */
export const reviewReplySchema = z.object({
    reviewId: z.number().int().positive(),
    content: z.string().trim().min(1, '回复内容不能为空').max(1000),
})

/** 评价统计与公开列表入参 */
export const reviewStatsSchema = z.object({ spuId: z.number().int().positive() })
export const reviewPublicListSchema = z.object({
    spuId: z.number().int().positive(),
    limit: z.number().int().min(1).max(50).default(20),
})
