/**
 * 商品域管理路由（一）：分类、品牌、属性分组、属性定义、预设值与分类属性绑定。
 * 复用约定：入参经 zod 校验，数据访问经 RPC 端口，会话权限由守卫统一校验。
 * 关键约束：写操作显式构造白名单 payload；业务失败由 RPC 写结果转为 ProductRequestError。
 */
import {
    attributeGroupListSchema,
    attributeGroupUpsertSchema,
    attributeListSchema,
    attributeUpsertSchema,
    attributeValueUpsertSchema,
    brandListSchema,
    brandUpsertSchema,
    categoryAttributeListSchema,
    categoryAttributeUpsertSchema,
    categoryUpsertSchema,
    idOnlySchema,
    parseBody,
} from './fields'
import { compactPayload, handleRoute, PRODUCT_PATHS, readGuards, writeGuards, type ProductRoute } from './shared'
import type { ProductRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ProductEndpoint } from '../../../modules/product/product.contracts'
import { okResult, type ProductPayload } from '../lib/response'
import { requireTenant } from '../middleware'

export function createCatalogRoutes(rpc: ProductRpc, store: SessionAuthStore): readonly ProductRoute[] {
    return [
        {
            method: 'POST',
            path: PRODUCT_PATHS.categoriesList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.CATEGORIES_LIST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const items = await rpc.categoryList(tenantId)
                    return okResult(ctx.scope, { items }, ProductEndpoint.CATEGORIES_LIST)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.categoriesUpsert,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.CATEGORIES_UPSERT, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(categoryUpsertSchema, ctx.request)
                    const data = await rpc.categoryUpsert(tenantId, compactPayload(input))
                    return okResult(ctx.scope, data, ProductEndpoint.CATEGORIES_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.categoriesDelete,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.CATEGORIES_DELETE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.categoryDelete(tenantId, id)
                    return okResult(ctx.scope, data, ProductEndpoint.CATEGORIES_DELETE)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.brandsList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.BRANDS_LIST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(brandListSchema, ctx.request)
                    const result = await rpc.brandList(tenantId, input.keyword ?? '', input.page, input.pageSize)
                    return okResult(
                        ctx.scope,
                        {
                            ...result,
                            page: input.page,
                            pageSize: input.pageSize,
                        },
                        ProductEndpoint.BRANDS_LIST,
                    )
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.brandsActive,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.BRANDS_ACTIVE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const items = await rpc.brandActive(tenantId)
                    return okResult(ctx.scope, { items }, ProductEndpoint.BRANDS_ACTIVE)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.brandsUpsert,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.BRANDS_UPSERT, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(brandUpsertSchema, ctx.request)
                    const data = await rpc.brandUpsert(tenantId, input)
                    return okResult(ctx.scope, data, ProductEndpoint.BRANDS_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.brandsDelete,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.BRANDS_DELETE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.brandDelete(tenantId, id)
                    return okResult(ctx.scope, data, ProductEndpoint.BRANDS_DELETE)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.attributeGroupsList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.ATTRIBUTE_GROUPS_LIST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(attributeGroupListSchema, ctx.request)
                    const items = await rpc.attributeGroupList(tenantId, input.keyword ?? '')
                    return okResult(ctx.scope, { items }, ProductEndpoint.ATTRIBUTE_GROUPS_LIST)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.attributeGroupsUpsert,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.ATTRIBUTE_GROUPS_UPSERT, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(attributeGroupUpsertSchema, ctx.request)
                    const data = await rpc.attributeGroupUpsert(tenantId, compactPayload(input))
                    return okResult(ctx.scope, data, ProductEndpoint.ATTRIBUTE_GROUPS_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.attributeGroupsDelete,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.ATTRIBUTE_GROUPS_DELETE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.attributeGroupDelete(tenantId, id)
                    return okResult(ctx.scope, data, ProductEndpoint.ATTRIBUTE_GROUPS_DELETE)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.attributesList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.ATTRIBUTES_LIST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(attributeListSchema, ctx.request)
                    const items = await rpc.attributeList(
                        tenantId,
                        input.groupId ?? null,
                        input.keyword ?? '',
                        input.status ?? null,
                    )
                    return okResult(ctx.scope, { items }, ProductEndpoint.ATTRIBUTES_LIST)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.attributesUpsert,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.ATTRIBUTES_UPSERT, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(attributeUpsertSchema, ctx.request)
                    const data = await rpc.attributeUpsert(tenantId, input)
                    return okResult(ctx.scope, data, ProductEndpoint.ATTRIBUTES_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.attributesDelete,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.ATTRIBUTES_DELETE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.attributeDelete(tenantId, id)
                    return okResult(ctx.scope, data, ProductEndpoint.ATTRIBUTES_DELETE)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.attributeValuesUpsert,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.ATTRIBUTE_VALUES_UPSERT, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(attributeValueUpsertSchema, ctx.request)
                    const data = await rpc.attributeValueUpsert(tenantId, input)
                    return okResult(ctx.scope, data, ProductEndpoint.ATTRIBUTE_VALUES_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.attributeValuesDelete,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.ATTRIBUTE_VALUES_DELETE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.attributeValueDelete(tenantId, id)
                    return okResult(ctx.scope, data, ProductEndpoint.ATTRIBUTE_VALUES_DELETE)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.categoryAttributesList,
            guards: readGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.CATEGORY_ATTRIBUTES_LIST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(categoryAttributeListSchema, ctx.request)
                    const items = await rpc.categoryAttributeList(tenantId, input.categoryId)
                    return okResult(ctx.scope, { items }, ProductEndpoint.CATEGORY_ATTRIBUTES_LIST)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.categoryAttributesUpsert,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.CATEGORY_ATTRIBUTES_UPSERT, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(categoryAttributeUpsertSchema, ctx.request)
                    const data = await rpc.categoryAttributeUpsert(tenantId, input)
                    return okResult(ctx.scope, data, ProductEndpoint.CATEGORY_ATTRIBUTES_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: PRODUCT_PATHS.categoryAttributesDelete,
            guards: writeGuards(store),
            handler: async (ctx): Promise<DispatchResult<ProductPayload>> =>
                handleRoute(ctx.scope, ProductEndpoint.CATEGORY_ATTRIBUTES_DELETE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(idOnlySchema, ctx.request)
                    const data = await rpc.categoryAttributeDelete(tenantId, id)
                    return okResult(ctx.scope, data, ProductEndpoint.CATEGORY_ATTRIBUTES_DELETE)
                }),
        },
    ]
}
