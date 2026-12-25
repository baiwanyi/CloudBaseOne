/**
 * 商品 RPC 端口：把商品域的 PostgREST 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数，与 content 同构；写入错误转 ProductRequestError。
 * 关键约束：全部调用参数化传参、不拼接 SQL；RDB 显式使用 GATEWAY 接入模式；写函数返回 {ok,data|code,message} 并在此统一解包。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { ProductRequestError } from './response'
import type {
    ProductAftersaleTemplateItem,
    ProductAftersaleTemplateUpsertInput,
    ProductAttributeGroupItem,
    ProductAttributeItem,
    ProductAttributeUpsertInput,
    ProductAttributeValueUpsertInput,
    ProductBrandItem,
    ProductBrandUpsertInput,
    ProductCategoryAttributeItem,
    ProductCategoryAttributeUpsertInput,
    ProductCategoryItem,
    ProductDetail,
    ProductItem,
    ProductListResult,
    ProductPriceLogItem,
    ProductSkuInput,
    ProductSkuTemplateItem,
    ProductSkuTemplateUpsertInput,
    ProductSpuAttributeInput,
    ProductStockAdjustInput,
    ProductStockInInput,
    ProductStockLogItem,
    ProductStockLookupResult,
    PublicAttributeItem,
    PublicBrandItem,
    PublicCategoryItem,
    PublicProductDetail,
    PublicProductItem,
} from '../../../modules/product/product.contracts'
import type { ProductFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    NOT_FOUND: 404,
    CONFLICT: 409,
    VALIDATION: 400,
}

/** 解包 RPC 写结果：ok 为真返回 data，否则抛业务错误 */
function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') {
        throw new Error('RPC 写入返回结构异常')
    }
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        const status = WRITE_STATUS[code] ?? 400
        throw new ProductRequestError(status, code, message)
    }
    return value.data as TData
}

/** RPC 调用端口：生产由 CloudBase SDK 实现，测试注入内存实现 */
export interface ProductRpc {
    categoryList(tenantId: string): Promise<ProductCategoryItem[]>
    categoryUpsert(tenantId: string, payload: Record<string, unknown>): Promise<{ id: number }>
    categoryDelete(tenantId: string, categoryId: number): Promise<{ id: number }>
    brandList(
        tenantId: string,
        keyword: string,
        page: number,
        pageSize: number,
    ): Promise<{ items: ProductBrandItem[]; total: number }>
    brandActive(tenantId: string): Promise<Array<{ id: number; name: string; image: string | null }>>
    brandUpsert(tenantId: string, payload: ProductBrandUpsertInput): Promise<{ id: number }>
    brandDelete(tenantId: string, brandId: number): Promise<{ id: number }>
    attributeGroupList(tenantId: string, keyword: string): Promise<ProductAttributeGroupItem[]>
    attributeGroupUpsert(tenantId: string, payload: Record<string, unknown>): Promise<{ id: number }>
    attributeGroupDelete(tenantId: string, groupId: number): Promise<{ id: number }>
    attributeList(
        tenantId: string,
        groupId: number | null,
        keyword: string,
        status: number | null,
    ): Promise<ProductAttributeItem[]>
    attributeUpsert(tenantId: string, payload: ProductAttributeUpsertInput): Promise<{ id: number }>
    attributeDelete(tenantId: string, attributeId: number): Promise<{ id: number }>
    attributeValueUpsert(tenantId: string, payload: ProductAttributeValueUpsertInput): Promise<{ id: number }>
    attributeValueDelete(tenantId: string, valueId: number): Promise<{ id: number }>
    categoryAttributeList(tenantId: string, categoryId: number): Promise<ProductCategoryAttributeItem[]>
    categoryAttributeUpsert(tenantId: string, payload: ProductCategoryAttributeUpsertInput): Promise<{ id: number }>
    categoryAttributeDelete(tenantId: string, bindingId: number): Promise<{ id: number }>
    spuAttributeSet(tenantId: string, spuId: number, items: ProductSpuAttributeInput[]): Promise<{ count: number }>
    productList(tenantId: string, query: Record<string, unknown>): Promise<ProductListResult<ProductItem>>
    productGet(tenantId: string, spuId: number): Promise<ProductDetail | null>
    productUpsert(tenantId: string, operator: string, payload: Record<string, unknown>): Promise<{ id: number }>
    productDelete(tenantId: string, spuId: number): Promise<{ id: number }>
    productStatus(tenantId: string, spuId: number, status: number): Promise<{ id: number; status: number }>
    productClone(tenantId: string, spuId: number): Promise<{ id: number }>
    saveFull(
        tenantId: string,
        operator: string,
        payload: Record<string, unknown>,
        skus: ProductSkuInput[] | null,
        attributes: ProductSpuAttributeInput[] | null,
    ): Promise<{ id: number }>
    spuAftersaleGet(tenantId: string, spuId: number): Promise<{ id: number | null } | null>
    priceLogs(
        tenantId: string,
        spuId: number | null,
        page: number,
        pageSize: number,
    ): Promise<{ items: ProductPriceLogItem[]; total: number }>
    skuBatchReplace(
        tenantId: string,
        spuId: number,
        operator: string,
        skus: ProductSkuInput[],
    ): Promise<{ count: number }>
    stockLookup(tenantId: string, skuId: number | null, code: string): Promise<ProductStockLookupResult | null>
    stockLogs(
        tenantId: string,
        skuId: number | null,
        page: number,
        pageSize: number,
    ): Promise<{ items: ProductStockLogItem[]; total: number }>
    stockIn(
        tenantId: string,
        input: ProductStockInInput,
        operator: string,
    ): Promise<{ id: number; stock: number; code: string | null }>
    stockAdjust(
        tenantId: string,
        input: ProductStockAdjustInput,
        operator: string,
    ): Promise<{ id: number; stock: number; code: string | null }>
    stockDeduct(
        tenantId: string,
        skuId: number,
        quantity: number,
        refId: string,
        operator: string,
    ): Promise<{ success: boolean; message: string; stock: number }>
    stockRollback(
        tenantId: string,
        refId: string,
    ): Promise<{ items: Array<{ skuId: number; before: number; after: number; change: number }> }>
    skuTemplateList(tenantId: string): Promise<ProductSkuTemplateItem[]>
    skuTemplateUpsert(tenantId: string, payload: ProductSkuTemplateUpsertInput): Promise<{ id: number }>
    skuTemplateDelete(tenantId: string, id: number): Promise<{ id: number }>
    aftersaleTemplateList(tenantId: string, keyword: string): Promise<ProductAftersaleTemplateItem[]>
    aftersaleTemplateUpsert(tenantId: string, payload: ProductAftersaleTemplateUpsertInput): Promise<{ id: number }>
    aftersaleTemplateDelete(tenantId: string, id: number): Promise<{ id: number }>
    publicCategories(tenantId: string): Promise<PublicCategoryItem[]>
    publicBrands(tenantId: string): Promise<PublicBrandItem[]>
    publicProductsList(
        tenantId: string,
        query: Record<string, unknown>,
    ): Promise<{ items: PublicProductItem[]; total: number; page: number; pageSize: number }>
    publicProductGet(tenantId: string, spuId: number): Promise<PublicProductDetail | null>
    publicAttributes(tenantId: string): Promise<PublicAttributeItem[]>
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: ProductFunctionConfig): ProductRpc {
    let cachedRdb: RdbService | null = null
    const getRdb = (): RdbService => {
        if (cachedRdb === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                accessKey: config.apiKey,
                endPointMode: 'GATEWAY',
            })
            cachedRdb = new RdbService(app)
        }
        return cachedRdb
    }
    const call = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
        const response = await getRdb().rpc<unknown>(fn, args)
        if (response.error !== null) {
            const message = response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`
            throw new Error(message)
        }
        return response.data
    }
    const read = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
        const value = await call(fn, args)
        if (value === null || value === undefined) throw new Error(`RPC ${fn} 返回空结果`)
        return value as T
    }
    const readNullable = async <T>(fn: string, args: Record<string, unknown>): Promise<T | null> => {
        const value = await call(fn, args)
        return (value === null || value === undefined ? null : value) as T | null
    }
    const write = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> =>
        expectWrite<TData>(await call(fn, args))

    return {
        publicCategories: (tenantId) => read('product_public_categories', { p_tenant_id: tenantId }),
        publicBrands: (tenantId) => read('product_public_brands', { p_tenant_id: tenantId }),
        publicProductsList: (tenantId, query) =>
            read('product_public_products_list', { p_tenant_id: tenantId, p_query: query }),
        publicProductGet: (tenantId, spuId) =>
            readNullable('product_public_product_get', { p_tenant_id: tenantId, p_spu_id: spuId }),
        publicAttributes: (tenantId) => read('product_public_attributes', { p_tenant_id: tenantId }),
        categoryList: (tenantId) => read('product_category_list', { p_tenant_id: tenantId }),
        categoryUpsert: (tenantId, payload) =>
            write('product_category_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        categoryDelete: (tenantId, categoryId) =>
            write('product_category_delete', { p_tenant_id: tenantId, p_category_id: categoryId }),

        brandList: (tenantId, keyword, page, pageSize) =>
            read('product_brand_list', {
                p_tenant_id: tenantId,
                p_keyword: keyword,
                p_page: page,
                p_page_size: pageSize,
            }),
        brandActive: (tenantId) => read('product_brand_active', { p_tenant_id: tenantId }),
        brandUpsert: (tenantId, payload) =>
            write('product_brand_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        brandDelete: (tenantId, brandId) =>
            write('product_brand_delete', { p_tenant_id: tenantId, p_brand_id: brandId }),

        attributeGroupList: (tenantId, keyword) =>
            read('product_attribute_group_list', { p_tenant_id: tenantId, p_keyword: keyword }),
        attributeGroupUpsert: (tenantId, payload) =>
            write('product_attribute_group_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        attributeGroupDelete: (tenantId, groupId) =>
            write('product_attribute_group_delete', { p_tenant_id: tenantId, p_group_id: groupId }),
        attributeList: (tenantId, groupId, keyword, status) =>
            read('product_attribute_list', {
                p_tenant_id: tenantId,
                p_group_id: groupId,
                p_keyword: keyword,
                p_status: status,
            }),
        attributeUpsert: (tenantId, payload) =>
            write('product_attribute_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        attributeDelete: (tenantId, attributeId) =>
            write('product_attribute_delete', { p_tenant_id: tenantId, p_attribute_id: attributeId }),
        attributeValueUpsert: (tenantId, payload) =>
            write('product_attribute_value_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        attributeValueDelete: (tenantId, valueId) =>
            write('product_attribute_value_delete', { p_tenant_id: tenantId, p_value_id: valueId }),
        categoryAttributeList: (tenantId, categoryId) =>
            read('product_category_attribute_list', { p_tenant_id: tenantId, p_category_id: categoryId }),
        categoryAttributeUpsert: (tenantId, payload) =>
            write('product_category_attribute_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        categoryAttributeDelete: (tenantId, bindingId) =>
            write('product_category_attribute_delete', { p_tenant_id: tenantId, p_binding_id: bindingId }),
        spuAttributeSet: (tenantId, spuId, items) =>
            write('product_spu_attribute_set', {
                p_tenant_id: tenantId,
                p_spu_id: spuId,
                p_items: items,
            }),

        saveFull: (tenantId, operator, payload, skus, attributes) =>
            write('product_save_full', {
                p_tenant_id: tenantId,
                p_operator: operator,
                p_payload: payload,
                p_skus: skus,
                p_attributes: attributes,
            }),
        spuAftersaleGet: (tenantId, spuId) =>
            readNullable('product_spu_aftersale_get', { p_tenant_id: tenantId, p_spu_id: spuId }),
        productList: (tenantId, query) => read('product_list', { p_tenant_id: tenantId, p_query: query }),
        productGet: (tenantId, spuId) => readNullable('product_get', { p_tenant_id: tenantId, p_spu_id: spuId }),
        productUpsert: (tenantId, operator, payload) =>
            write('product_upsert', { p_tenant_id: tenantId, p_operator: operator, p_payload: payload }),
        productDelete: (tenantId, spuId) => write('product_delete', { p_tenant_id: tenantId, p_spu_id: spuId }),
        productStatus: (tenantId, spuId, status) =>
            write('product_status', { p_tenant_id: tenantId, p_spu_id: spuId, p_status: status }),
        productClone: (tenantId, spuId) => write('product_clone', { p_tenant_id: tenantId, p_spu_id: spuId }),
        priceLogs: (tenantId, spuId, page, pageSize) =>
            read('product_price_logs', {
                p_tenant_id: tenantId,
                p_spu_id: spuId,
                p_page: page,
                p_page_size: pageSize,
            }),
        skuBatchReplace: (tenantId, spuId, operator, skus) =>
            write('product_sku_batch_replace', {
                p_tenant_id: tenantId,
                p_spu_id: spuId,
                p_operator: operator,
                p_skus: skus,
            }),

        stockLookup: (tenantId, skuId, code) =>
            readNullable('product_stock_lookup', {
                p_tenant_id: tenantId,
                p_sku_id: skuId,
                p_code: code,
            }),
        stockLogs: (tenantId, skuId, page, pageSize) =>
            read('product_stock_logs', {
                p_tenant_id: tenantId,
                p_sku_id: skuId,
                p_page: page,
                p_page_size: pageSize,
            }),
        stockIn: (tenantId, input, operator) =>
            write('product_stock_in', {
                p_tenant_id: tenantId,
                p_sku_id: input.skuId,
                p_quantity: input.quantity,
                p_remark: input.remark ?? '',
                p_operator: operator,
            }),
        stockAdjust: (tenantId, input, operator) =>
            write('product_stock_adjust', {
                p_tenant_id: tenantId,
                p_sku_id: input.skuId,
                p_quantity: input.quantity,
                p_remark: input.remark ?? '',
                p_operator: operator,
            }),
        stockDeduct: (tenantId, skuId, quantity, refId, operator) =>
            write('product_stock_deduct', {
                p_tenant_id: tenantId,
                p_sku_id: skuId,
                p_quantity: quantity,
                p_ref_id: refId,
                p_operator: operator,
            }),
        stockRollback: (tenantId, refId) => write('product_stock_rollback', { p_tenant_id: tenantId, p_ref_id: refId }),

        skuTemplateList: (tenantId) => read('product_sku_template_list', { p_tenant_id: tenantId }),
        skuTemplateUpsert: (tenantId, payload) =>
            write('product_sku_template_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        skuTemplateDelete: (tenantId, id) => write('product_sku_template_delete', { p_tenant_id: tenantId, p_id: id }),

        aftersaleTemplateList: (tenantId, keyword) =>
            read('product_aftersale_template_list', { p_tenant_id: tenantId, p_keyword: keyword }),
        aftersaleTemplateUpsert: (tenantId, payload) =>
            write('product_aftersale_template_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        aftersaleTemplateDelete: (tenantId, id) =>
            write('product_aftersale_template_delete', { p_tenant_id: tenantId, p_id: id }),
    }
}
