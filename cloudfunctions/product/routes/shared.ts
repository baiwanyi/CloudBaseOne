/**
 * 路由公共构造：商品函数统一的路由类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：全部端点需会话鉴权，读用 product:read、写用 product:update；租户由固定单租户回填。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import { PermissionCode } from '@packages/contracts'
import { createTerminalOrSessionGuard, readEnvString } from '@packages/fn'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { ProductPermission } from '../../../modules/product/product.contracts'
import { normalizeRouteError, type ProductPayload } from '../lib/response'
import {
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    type ProductScope,
} from '../middleware'

export type ProductRoute = RouteDefinition<ProductScope, ProductPayload>

/** 读取类守卫组合：来源 → JSON → 限流 → 会话 product:read → 租户 */
/** 公开只读守卫：限流与固定单租户，不校验会话与权限码；数据过滤由公开 RPC 强制 */
export function publicGuards(): readonly HttpGuard<ProductScope>[] {
    return [createRateGuard('public'), createTenantGuard()]
}

export function readGuards(): readonly HttpGuard<ProductScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createTerminalOrSessionGuard(
            readEnvString('TERMINAL_SESSION_KEY'),
            ProductPermission.READ,
            createSessionGuard(ProductPermission.READ),
        ),
        createTenantGuard(),
    ]
}

/** 写入类守卫组合：来源 → JSON → 限流 → 会话 product:update → 租户 */
export function writeGuards(): readonly HttpGuard<ProductScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('write'),
        createTerminalOrSessionGuard(
            readEnvString('TERMINAL_SESSION_KEY'),
            ProductPermission.UPDATE,
            createSessionGuard(ProductPermission.UPDATE),
        ),
        createTenantGuard(),
    ]
}

/** 会员地址读守卫：来源 → JSON → 限流 → 会话 member:read → 租户 */
export function memberReadGuards(): readonly HttpGuard<ProductScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('read'),
        createSessionGuard(PermissionCode.MEMBER_READ),
        createTenantGuard(),
    ]
}

/** 会员地址写守卫：来源 → JSON → 限流 → 会话 member:update → 租户 */
export function memberWriteGuards(): readonly HttpGuard<ProductScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('write'),
        createSessionGuard(PermissionCode.MEMBER_UPDATE),
        createTenantGuard(),
    ]
}

export function handleRoute(
    scope: ProductScope,
    action: string,
    run: () => Promise<DispatchResult<ProductPayload>>,
): Promise<DispatchResult<ProductPayload>> {
    scope.action = action
    return run()
}

export const productNormalizer = createEnvelopeNormalizer<ProductPayload, ProductScope>({
    mapError: (error, scope): NormalizedFailure<ProductPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<ProductPayload> => normalizeRouteError(error, scope),
})

/** 过滤掉值为 undefined 的键，避免 RPC 入参携带未定义字段 */
export function compactPayload(record: object): Record<string, unknown> {
    const result: Record<string, unknown> = {}
    for (const [key, value] of Object.entries(record)) {
        if (value !== undefined) result[key] = value
    }
    return result
}

/** 函数内路由路径：与 pathPrefix=/product 拼接后对应契约端点 */
export const PRODUCT_PATHS = {
    categoriesList: '/categories/list',
    categoriesUpsert: '/categories/upsert',
    categoriesDelete: '/categories/delete',
    brandsList: '/brands/list',
    brandsActive: '/brands/active',
    brandsUpsert: '/brands/upsert',
    brandsDelete: '/brands/delete',
    attributeGroupsList: '/attribute-groups/list',
    attributeGroupsUpsert: '/attribute-groups/upsert',
    attributeGroupsDelete: '/attribute-groups/delete',
    attributesList: '/attributes/list',
    attributesUpsert: '/attributes/upsert',
    attributesDelete: '/attributes/delete',
    attributeValuesUpsert: '/attribute-values/upsert',
    attributeValuesDelete: '/attribute-values/delete',
    categoryAttributesList: '/category-attributes/list',
    categoryAttributesUpsert: '/category-attributes/upsert',
    categoryAttributesDelete: '/category-attributes/delete',
    productsList: '/products/list',
    productsGet: '/products/get',
    productsUpsert: '/products/upsert',
    productsDelete: '/products/delete',
    productsStatus: '/products/status',
    productsClone: '/products/clone',
    productsPriceLogs: '/products/price-logs',
    productsAttributesSet: '/products/attributes/set',
    productsAftersaleGet: '/products/aftersale/get',
    skuTemplatesList: '/sku-templates/list',
    skuTemplatesUpsert: '/sku-templates/upsert',
    skuTemplatesDelete: '/sku-templates/delete',
    aftersaleTemplatesList: '/aftersale-templates/list',
    publicCategories: '/public/categories',
    publicBrands: '/public/brands',
    publicProductsList: '/public/products/list',
    publicProductDetail: '/public/products/detail',
    publicAttributes: '/public/attributes',
    publicMallHome: '/public/mall/home',
    publicMallCategory: '/public/mall/category',
    publicMallDetail: '/public/mall/detail',
    mallFreightList: '/mall/freight/list',
    mallFreightUpsert: '/mall/freight/upsert',
    mallAddressList: '/mall/address/list',
    mallAddressUpsert: '/mall/address/upsert',
    mallAddressDelete: '/mall/address/delete',
    reviewsList: '/reviews/list',
    reviewsAudit: '/reviews/audit',
    reviewsReply: '/reviews/reply',
    reviewsStats: '/reviews/stats',
    publicReviewsList: '/public/reviews/list',
    customerAddressList: '/public/mall/address/list',
    customerAddressUpsert: '/public/mall/address/upsert',
    customerAddressDelete: '/public/mall/address/delete',
    customerReviewCreate: '/public/mall/reviews/create',
    customerReviewFollowUp: '/public/mall/reviews/follow-up',
    customerConsentUpsert: '/public/mall/consent/upsert',
    customerConsentList: '/public/mall/consent/list',
    customerDataExport: '/public/mall/data/export',
    customerAnonymize: '/public/mall/account/anonymize',
    customerStockState: '/public/mall/stock-state',
    dailyLoginClaim: '/public/mall/daily-login/claim',
    favoriteToggle: '/public/mall/favorite/toggle',
    favoriteList: '/public/mall/favorite/list',
    viewHistoryAdd: '/public/mall/view-history/add',
    viewHistoryList: '/public/mall/view-history/list',
} as const
