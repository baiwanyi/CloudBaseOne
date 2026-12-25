/**
 * 商品模块服务层：封装分类、品牌、属性、商品与库存端点的会话鉴权调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /product 端点，响应已由 V4 包络解包为业务数据。
 * 关键约束：所有写操作带租户标识并经会话 Cookie + CSRF；不在此维护认证状态或本地缓存。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    ProductAftersaleTemplateItem,
    ProductAftersaleTemplateUpsertInput,
    ProductAttributeGroupItem,
    ProductAttributeGroupUpsertInput,
    ProductAttributeItem,
    ProductAttributeUpsertInput,
    ProductAttributeValueUpsertInput,
    ProductBrandItem,
    ProductBrandUpsertInput,
    ProductCategoryAttributeItem,
    ProductCategoryAttributeUpsertInput,
    ProductCategoryItem,
    ProductCategoryUpsertInput,
    ProductDetail,
    ProductItem,
    ProductListInput,
    ProductListResult,
    ProductPriceLogItem,
    ProductSkuTemplateItem,
    ProductSkuTemplateUpsertInput,
    ProductSpuAttributeInput,
    ProductStockAdjustInput,
    ProductStockInInput,
    ProductStockLookupResult,
    ProductStockLogItem,
    ProductUpsertInput,
} from '../product.contracts'

/** 品牌下拉选项 */
export interface ProductBrandOption {
    id: number
    name: string
    image: string | null
}

/** 写入端点通用返回：资源 ID */
export interface ProductIdResult {
    id: number
}

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/product', path, Object.fromEntries(Object.entries(body)))
}

export const productService = {
    listCategories: async (): Promise<ProductCategoryItem[]> => {
        const result = await call<{ items: ProductCategoryItem[] }>('/categories/list')
        return result.items
    },
    upsertCategory: (input: ProductCategoryUpsertInput): Promise<ProductIdResult> => call('/categories/upsert', input),
    deleteCategory: (id: number): Promise<ProductIdResult> => call('/categories/delete', { id }),

    listBrands: (input: {
        keyword?: string
        page: number
        pageSize: number
    }): Promise<ProductListResult<ProductBrandItem>> => call('/brands/list', input),
    listActiveBrands: async (): Promise<ProductBrandOption[]> => {
        const result = await call<{ items: ProductBrandOption[] }>('/brands/active')
        return result.items
    },
    upsertBrand: (input: ProductBrandUpsertInput): Promise<ProductIdResult> => call('/brands/upsert', input),
    deleteBrand: (id: number): Promise<ProductIdResult> => call('/brands/delete', { id }),

    listAttributeGroups: async (keyword = ''): Promise<ProductAttributeGroupItem[]> => {
        const result = await call<{ items: ProductAttributeGroupItem[] }>('/attribute-groups/list', { keyword })
        return result.items
    },
    upsertAttributeGroup: (input: ProductAttributeGroupUpsertInput): Promise<ProductIdResult> =>
        call('/attribute-groups/upsert', input),
    deleteAttributeGroup: (id: number): Promise<ProductIdResult> => call('/attribute-groups/delete', { id }),

    listAttributes: async (
        input: { groupId?: number; keyword?: string; status?: 0 | 1 } = {},
    ): Promise<ProductAttributeItem[]> => {
        const result = await call<{ items: ProductAttributeItem[] }>('/attributes/list', input)
        return result.items
    },
    upsertAttribute: (input: ProductAttributeUpsertInput): Promise<ProductIdResult> =>
        call('/attributes/upsert', input),
    deleteAttribute: (id: number): Promise<ProductIdResult> => call('/attributes/delete', { id }),

    upsertAttributeValue: (input: ProductAttributeValueUpsertInput): Promise<ProductIdResult> =>
        call('/attribute-values/upsert', input),
    deleteAttributeValue: (id: number): Promise<ProductIdResult> => call('/attribute-values/delete', { id }),

    listCategoryAttributes: async (categoryId: number): Promise<ProductCategoryAttributeItem[]> => {
        const result = await call<{ items: ProductCategoryAttributeItem[] }>('/category-attributes/list', {
            categoryId,
        })
        return result.items
    },
    upsertCategoryAttribute: (input: ProductCategoryAttributeUpsertInput): Promise<ProductIdResult> =>
        call('/category-attributes/upsert', input),
    deleteCategoryAttribute: (id: number): Promise<ProductIdResult> => call('/category-attributes/delete', { id }),

    listProducts: (input: ProductListInput): Promise<ProductListResult<ProductItem>> => call('/products/list', input),
    getProduct: async (id: number): Promise<ProductDetail> => {
        const result = await call<{ item: ProductDetail }>('/products/get', { id })
        return result.item
    },
    saveProduct: (input: ProductUpsertInput): Promise<ProductIdResult> => call('/products/upsert', input),
    deleteProduct: (id: number): Promise<ProductIdResult> => call('/products/delete', { id }),
    setProductStatus: (id: number, status: 0 | 1): Promise<ProductIdResult> => call('/products/status', { id, status }),
    cloneProduct: (id: number): Promise<ProductIdResult> => call('/products/clone', { id }),
    getProductAftersale: async (id: number): Promise<number | null> => {
        const result = await call<{ id: number | null }>('/products/aftersale/get', { id })
        return result.id
    },
    listProductPriceLogs: (
        id: number | null,
        page: number,
        pageSize: number,
    ): Promise<ProductListResult<ProductPriceLogItem>> =>
        call('/products/price-logs', { ...(id === null ? {} : { id }), page, pageSize }),
    setProductAttributes: (id: number, items: ProductSpuAttributeInput[]): Promise<{ count: number }> =>
        call('/products/attributes/set', { id, items }),

    lookupStock: (input: { skuId?: number; code?: string }): Promise<ProductStockLookupResult> =>
        call('/stock/lookup', input),
    listStockLogs: (input: {
        skuId?: number | null
        page: number
        pageSize: number
    }): Promise<ProductListResult<ProductStockLogItem>> => call('/stock/logs', input),
    stockIn: (input: ProductStockInInput): Promise<{ id: number; stock: number; code: string | null }> =>
        call('/stock/in', input),
    adjustStock: (input: ProductStockAdjustInput): Promise<{ id: number; stock: number; code: string | null }> =>
        call('/stock/adjust', input),
    deductStock: (input: {
        skuId: number
        quantity: number
        refId: string
    }): Promise<{
        success: boolean
        message: string
        stock: number
    }> => call('/stock/deduct', input),
    rollbackStock: (
        refId: string,
    ): Promise<{
        items: Array<{ skuId: number; before: number; after: number; change: number }>
    }> => call('/stock/rollback', { refId }),

    listSkuTemplates: async (): Promise<ProductSkuTemplateItem[]> => {
        const result = await call<{ items: ProductSkuTemplateItem[] }>('/sku-templates/list')
        return result.items
    },
    upsertSkuTemplate: (input: ProductSkuTemplateUpsertInput): Promise<ProductIdResult> =>
        call('/sku-templates/upsert', input),
    deleteSkuTemplate: (id: number): Promise<ProductIdResult> => call('/sku-templates/delete', { id }),

    listAftersaleTemplates: async (keyword = ''): Promise<ProductAftersaleTemplateItem[]> => {
        const result = await call<{ items: ProductAftersaleTemplateItem[] }>('/aftersale-templates/list', { keyword })
        return result.items
    },
    upsertAftersaleTemplate: (input: ProductAftersaleTemplateUpsertInput): Promise<ProductIdResult> =>
        call('/aftersale-templates/upsert', input),
    deleteAftersaleTemplate: (id: number): Promise<ProductIdResult> => call('/aftersale-templates/delete', { id }),
}
