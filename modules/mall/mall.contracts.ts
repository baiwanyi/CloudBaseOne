/**
 * 商城 6.1 共享契约：声明公开商城端点、白名单 DTO 与统一空态结构。
 * 复用约定：本模块只含类型与常量，端点路径含 /product 网关前缀；由 product 云函数与前端/小程序共用。
 * 关键约束：DTO 不包含 SPU/SKU 编码与成本；无数据时统一使用 empty 与 emptyReason 字段。
 */

/** 公开商城端点相对路径 */
export const MallPublicEndpoint = {
    HOME: '/product/public/mall/home',
    CATEGORY: '/product/public/mall/category',
    DETAIL: '/product/public/mall/detail',
} as const

export type MallPublicEndpointValue = (typeof MallPublicEndpoint)[keyof typeof MallPublicEndpoint]

/** 商城频道 */
export type MallChannel = 'GENERAL' | 'SEASONAL' | 'CUSTOM'

/** 公开商城空态原因 */
export type MallEmptyReason = 'NO_MALL_PRODUCTS' | 'NO_MATCHED_PRODUCTS' | 'PRODUCT_NOT_AVAILABLE'

/** 商城分类项 */
export interface MallCategoryItem {
    id: number
    parentId: number | null
    name: string
    image: string | null
    sort: number
}

/** 商城商品摘要（白名单字段） */
export interface MallProductSummaryItem {
    id: number
    title: string
    summary: string | null
    cover: string | null
    images: readonly unknown[]
    suggestPriceCents: number
    mallChannel: MallChannel
    stock: number
}

/** 商城首页结果 */
export interface MallHomeResult {
    categories: MallCategoryItem[]
    items: MallProductSummaryItem[]
    empty: boolean
    emptyReason: MallEmptyReason | null
}

/** 商城分类检索入参 */
export interface MallCategoryQuery {
    categoryId?: number
    keyword?: string
    page?: number
    pageSize?: number
}

/** 商城分类检索结果 */
export interface MallCategoryResult {
    items: MallProductSummaryItem[]
    total: number
    page: number
    pageSize: number
    empty: boolean
    emptyReason: MallEmptyReason | null
}

/** 商城 SKU 白名单项（不含编码） */
export interface MallSkuItem {
    id: number
    specName: string
    specValue: string
    priceCents: number
    stock: number
    image: string | null
}

/** 商城商品属性项 */
export interface MallAttributeItem {
    attributeId: number
    value: string
}

/** 商城商品详情（白名单字段，不含编码与成本） */
export interface MallProductDetail {
    id: number
    title: string
    summary: string | null
    details: string | null
    categoryId: number | null
    categoryName: string | null
    brandId: number | null
    brandName: string | null
    suggestPriceCents: number
    cover: string | null
    images: readonly unknown[]
    mallChannel: MallChannel
    stock: number
    skuCount: number
    skus: MallSkuItem[]
    attributes: MallAttributeItem[]
}

/** 商城商品详情结果 */
export interface MallDetailResult {
    item: MallProductDetail | null
    empty: boolean
    emptyReason: MallEmptyReason | null
}

/** 商城管理端点相对路径（会话鉴权） */
export const MallAdminEndpoint = {
    FREIGHT_LIST: '/product/mall/freight/list',
    FREIGHT_UPSERT: '/product/mall/freight/upsert',
    ADDRESS_LIST: '/product/mall/address/list',
    ADDRESS_UPSERT: '/product/mall/address/upsert',
    ADDRESS_DELETE: '/product/mall/address/delete',
} as const

export type MallAdminEndpointValue = (typeof MallAdminEndpoint)[keyof typeof MallAdminEndpoint]

/** 运费计价方式：固定运费或按地区 */
export type MallFreightKind = 'FIXED' | 'REGION'

/** 运费规则（金额单位为分） */
export interface MallFreightRule {
    kind?: MallFreightKind
    baseFeeCents?: number
    extraFeeCents?: number
    freeThresholdCents?: number
    regions?: string[]
}

/** 运费模板项 */
export interface MallFreightTemplateItem {
    id: number
    name: string
    rule: MallFreightRule
    status: 0 | 1
    isDefault: boolean
    updatedAt: string
}

export interface MallFreightTemplateListResult {
    items: MallFreightTemplateItem[]
    empty: boolean
}

/** 运费模板保存入参：提供 id 为更新，否则新建 */
export interface MallFreightTemplateUpsertInput {
    id?: number
    name: string
    rule: MallFreightRule
    status?: 0 | 1
    isDefault?: boolean
}

/** 顾客收货地址项 */
export interface CustomerAddressItem {
    id: number
    receiver: string
    phone: string
    region: string
    detail: string
    isDefault: boolean
    updatedAt: string
}

export interface CustomerAddressListResult {
    items: CustomerAddressItem[]
    empty: boolean
}

/** 顾客地址保存入参：customerId 为地址归属 */
export interface CustomerAddressUpsertInput {
    id?: number
    customerId: number
    receiver: string
    phone: string
    region?: string
    detail: string
    isDefault?: boolean
}

export interface CustomerAddressDeleteInput {
    customerId: number
    id: number
}

export interface CustomerAddressDeleteResult {
    id: number
    deleted: boolean
}
