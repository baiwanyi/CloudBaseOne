/**
 * 商品域契约：声明商品、SKU、分类、品牌、属性与库存的前后端共享 DTO 与端点常量。
 * 复用约定：商品云函数与 modules/product 模块统一从此处取类型与路径，不各自内联字符串。
 * 关键约束：金额统一以整数分（*Cents）传输，避免浮点精度漂移；本模块只含类型与常量，禁止运行时依赖。
 */
import type { MallChannel } from '@packages/shared-types/product'

/** 通用状态：0=停用 1=启用 */
export type ProductStatus = 0 | 1

/** 商品状态：-1=已删除 0=下架 1=上架 */
export type ProductSpuStatus = -1 | 0 | 1

/** 属性输入类型：input=文本输入 single=单选 multi=多选 */
export type ProductInputType = 'input' | 'single' | 'multi'

/** 商品云函数端点相对路径（网关挂载 /product 前缀后的完整路径） */
export const ProductEndpoint = {
    CATEGORIES_LIST: '/product/categories/list',
    CATEGORIES_UPSERT: '/product/categories/upsert',
    CATEGORIES_DELETE: '/product/categories/delete',
    BRANDS_LIST: '/product/brands/list',
    BRANDS_ACTIVE: '/product/brands/active',
    BRANDS_UPSERT: '/product/brands/upsert',
    BRANDS_DELETE: '/product/brands/delete',
    ATTRIBUTE_GROUPS_LIST: '/product/attribute-groups/list',
    ATTRIBUTE_GROUPS_UPSERT: '/product/attribute-groups/upsert',
    ATTRIBUTE_GROUPS_DELETE: '/product/attribute-groups/delete',
    ATTRIBUTES_LIST: '/product/attributes/list',
    ATTRIBUTES_UPSERT: '/product/attributes/upsert',
    ATTRIBUTES_DELETE: '/product/attributes/delete',
    ATTRIBUTE_VALUES_UPSERT: '/product/attribute-values/upsert',
    ATTRIBUTE_VALUES_DELETE: '/product/attribute-values/delete',
    CATEGORY_ATTRIBUTES_LIST: '/product/category-attributes/list',
    CATEGORY_ATTRIBUTES_UPSERT: '/product/category-attributes/upsert',
    CATEGORY_ATTRIBUTES_DELETE: '/product/category-attributes/delete',
    PRODUCTS_LIST: '/product/products/list',
    PRODUCTS_GET: '/product/products/get',
    PRODUCTS_UPSERT: '/product/products/upsert',
    PRODUCTS_DELETE: '/product/products/delete',
    PRODUCTS_STATUS: '/product/products/status',
    PRODUCTS_CLONE: '/product/products/clone',
    PRODUCTS_PRICE_LOGS: '/product/products/price-logs',
    PRODUCTS_ATTRIBUTES_SET: '/product/products/attributes/set',
    PRODUCTS_AFTERSALE_GET: '/product/products/aftersale/get',
    SKU_TEMPLATES_LIST: '/product/sku-templates/list',
    SKU_TEMPLATES_UPSERT: '/product/sku-templates/upsert',
    SKU_TEMPLATES_DELETE: '/product/sku-templates/delete',
    AFTERSALE_TEMPLATES_LIST: '/product/aftersale-templates/list',
    REVIEWS_LIST: '/product/reviews/list',
    REVIEWS_AUDIT: '/product/reviews/audit',
    REVIEWS_REPLY: '/product/reviews/reply',
    REVIEWS_STATS: '/product/reviews/stats',
} as const

/** 商品域权限码 */
export const ProductPermission = {
    READ: 'product:read',
    UPDATE: 'product:update',
} as const

export type ProductEndpointValue = (typeof ProductEndpoint)[keyof typeof ProductEndpoint]

/** 分页入参 */
export interface ProductPageQuery {
    page?: number
    pageSize?: number
}

/** 分页列表包装 */
export interface ProductListResult<TItem> {
    items: TItem[]
    total: number
    page: number
    pageSize: number
}

/** 分类项 */
export interface ProductCategoryItem {
    id: number
    parentId: number | null
    name: string
    image: string | null
    sort: number
    status: ProductStatus
    createdAt: string
    updatedAt: string
}

/** 分类树节点 */
export interface ProductCategoryNode extends ProductCategoryItem {
    children: ProductCategoryNode[]
}

/** 分类写入入参：id 存在即更新 */
export interface ProductCategoryUpsertInput {
    id?: number
    parentId?: number | null
    name: string
    image?: string | null
    sort?: number
    status?: ProductStatus
}

/** 品牌项 */
export interface ProductBrandItem {
    id: number
    name: string
    image: string | null
    description: string | null
    sort: number
    status: ProductStatus
    createdAt: string
    updatedAt: string
}

/** 品牌写入入参 */
export interface ProductBrandUpsertInput {
    id?: number
    name: string
    image?: string | null
    description?: string | null
    sort?: number
    status?: ProductStatus
}

/** 属性分组项 */
export interface ProductAttributeGroupItem {
    id: number
    name: string
    sort: number
    status: ProductStatus
    remark: string | null
    attributeCount: number
    createdAt: string
    updatedAt: string
}

/** 属性分组写入入参 */
export interface ProductAttributeGroupUpsertInput {
    id?: number
    name: string
    sort?: number
    status?: ProductStatus
    remark?: string | null
}

/** 属性预设值项 */
export interface ProductAttributeValueItem {
    id: number
    attributeId: number
    value: string
    sort: number
    status: ProductStatus
    createdAt: string
    updatedAt: string
}

/** 属性预设值写入入参 */
export interface ProductAttributeValueUpsertInput {
    id?: number
    attributeId: number
    value: string
    sort?: number
    status?: ProductStatus
}

/** 属性定义项（含预设值） */
export interface ProductAttributeItem {
    id: number
    groupId: number
    name: string
    inputType: ProductInputType
    isRequired: boolean
    sort: number
    status: ProductStatus
    remark: string | null
    presetValues: ProductAttributeValueItem[]
    createdAt: string
    updatedAt: string
}

/** 属性定义写入入参 */
export interface ProductAttributeUpsertInput {
    id?: number
    groupId: number
    name: string
    inputType?: ProductInputType
    isRequired?: boolean
    sort?: number
    status?: ProductStatus
    remark?: string | null
}

/** 分类-属性绑定项（继承祖先分类绑定后返回） */
export interface ProductCategoryAttributeItem {
    id: number
    categoryId: number
    attributeId: number
    attributeName: string
    inputType: ProductInputType
    isRequired: boolean
    sort: number
    createdAt: string
    updatedAt: string
}

/** 分类-属性绑定写入入参 */
export interface ProductCategoryAttributeUpsertInput {
    id?: number
    categoryId: number
    attributeId: number
    isRequired?: boolean
    sort?: number
}

/** SKU 项 */
export interface ProductSkuItem {
    id: number
    spuId: number
    specName: string
    specValue: string
    priceCents: number
    stock: number
    code: string | null
    image: string | null
    status: ProductStatus
    createdAt: string
    updatedAt: string
}

/** SKU 写入入参（商品保存时按 id 保留或新增，未携带 id 视为新增） */
export interface ProductSkuInput {
    id?: number
    specName: string
    specValue: string
    priceCents: number
    stock: number
    code?: string | null
    image?: string | null
}

/** SPU 属性值项 */
export interface ProductSpuAttributeItem {
    id: number
    spuId: number
    attributeId: number
    value: string
    createdAt: string
    updatedAt: string
}

/** SPU 属性值写入入参 */
export interface ProductSpuAttributeInput {
    attributeId: number
    value: string
}

/** 商品列表项 */
export interface ProductItem {
    id: number
    publicId: string
    title: string
    code: string | null
    categoryId: number | null
    categoryName: string | null
    brandId: number | null
    brandName: string | null
    summary: string | null
    suggestPriceCents: number
    hasSku: boolean
    cover: string | null
    images: string[]
    status: ProductSpuStatus
    mallVisible: boolean
    mallChannel: MallChannel
    sort: number
    stock: number
    skuCount: number
    createdAt: string
    updatedAt: string
}

/** 商品详情 */
export interface ProductDetail extends ProductItem {
    details: string | null
    skus: ProductSkuItem[]
    attributes: ProductSpuAttributeItem[]
}

/** 商品列表查询入参 */
export interface ProductListInput extends ProductPageQuery {
    keyword?: string
    categoryId?: number | null
    brandId?: number | null
    status?: ProductSpuStatus
    sortBy?: 'sort' | 'suggestPrice' | 'createdAt' | 'title'
    sortOrder?: 'asc' | 'desc'
}

/** 商品保存入参：创建与更新合一，skus 与 attributes 存在时整体替换 */
export interface ProductUpsertInput {
    id?: number
    title: string
    categoryId?: number | null
    brandId?: number | null
    code?: string | null
    summary?: string | null
    details?: string | null
    suggestPriceCents?: number
    hasSku?: boolean
    cover?: string | null
    images?: string[]
    sort?: number
    status?: ProductStatus
    mallVisible?: boolean
    mallChannel?: MallChannel
    aftersaleTemplateId?: number | null
    skus?: ProductSkuInput[]
    attributes?: ProductSpuAttributeInput[]
}

/** 商品价格变更日志项 */
export interface ProductPriceLogItem {
    id: number
    spuId: number
    oldPriceCents: number
    newPriceCents: number
    operator: string | null
    createdAt: string
}

/** SKU 模板规格组 */
export interface ProductSpecGroupItem {
    name: string
    values: string[]
}

/** SKU 规格模板项 */
export interface ProductSkuTemplateItem {
    id: number
    name: string
    specs: ProductSpecGroupItem[]
    sort: number
    createdAt: string
    updatedAt: string
}

/** SKU 规格模板写入入参 */
export interface ProductSkuTemplateUpsertInput {
    id?: number
    name: string
    specs: ProductSpecGroupItem[]
    sort?: number
}

/** 售后模板项（正文为 Markdown） */
export interface ProductAftersaleTemplateItem {
    id: number
    title: string
    content: string
    sort: number
    status: ProductStatus
    createdAt: string
    updatedAt: string
}

/** 售后模板写入入参 */
/** 对外公开只读端点：供小程序等外部程序调用，免会话、仅白名单字段 */
export const ProductPublicEndpoint = {
    CATEGORIES: '/product/public/categories',
    BRANDS: '/product/public/brands',
    PRODUCTS_LIST: '/product/public/products/list',
    PRODUCT_DETAIL: '/product/public/products/detail',
    ATTRIBUTES: '/product/public/attributes',
    REVIEWS_LIST: '/product/public/reviews/list',
} as const

/** 公开分类项 */
export interface PublicCategoryItem {
    id: number
    parentId: number | null
    name: string
    image: string | null
    sort: number
}

/** 公开品牌项 */
export interface PublicBrandItem {
    id: number
    name: string
    image: string | null
    description: string | null
}

/** 公开商品列表项 */
export interface PublicProductItem {
    id: number
    title: string
    code: string | null
    categoryId: number | null
    categoryName: string | null
    brandId: number | null
    brandName: string | null
    summary: string | null
    suggestPriceCents: number
    hasSku: boolean
    cover: string | null
    images: string[]
    sort: number
    stock: number
    skuCount: number
    createdAt: string
}

/** 公开商品详情 */
export interface PublicProductDetail extends PublicProductItem {
    details: string | null
    skus: Array<{
        id: number
        specName: string
        specValue: string
        priceCents: number
        stock: number
        code: string | null
        image: string | null
    }>
    attributes: Array<{ attributeId: number; value: string }>
    aftersaleTemplate: { title: string; content: string } | null
}

/** 公开属性定义 */
export interface PublicAttributeItem {
    id: number
    groupId: number
    groupName: string
    name: string
    inputType: ProductInputType
    isRequired: boolean
    presetValues: Array<{ id: number; value: string }>
}

/** 评价状态：待审核 / 已通过 / 已拒绝 */
export type ReviewStatus = 0 | 1 | 2

/** 评价管理项 */
export interface ReviewItem {
    id: number
    orderId: number
    spuId: number
    skuId: number
    rating: number
    content: string
    status: ReviewStatus
    auditBy: string | null
    imageFileIds: number[]
    reply: { content: string; operator: string | null; createdAt: string } | null
    createdAt: string
}

/** 评价审核队列查询与结果 */
export interface ReviewListInput {
    status?: ReviewStatus
    spuId?: number
    page?: number
    pageSize?: number
}

export interface ReviewListResult {
    items: ReviewItem[]
    total: number
    page: number
    pageSize: number
}

/** 评价审核入参 */
export interface ReviewAuditInput {
    id: number
    status: 1 | 2
    auditBy?: string
}

/** 商家回复入参 */
export interface ReviewReplyInput {
    reviewId: number
    content: string
    operator?: string
}

/** 商品评价统计 */
export interface ReviewStatsResult {
    spuId: number
    reviewCount: number
    goodCount: number
    avgRating: string
    imageCount: number
    replyCount: number
}

/** 公开评价项：不含顾客标识与订单号 */
export interface PublicReviewItem {
    id: number
    rating: number
    content: string
    imageFileIds: number[]
    reply: { content: string; createdAt: string } | null
    createdAt: string
}
