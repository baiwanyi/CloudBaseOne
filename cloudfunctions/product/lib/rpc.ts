/**
 * 商品 RPC 端口：把商品域的 PostgREST 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数，与 content 同构；写入错误转 ProductRequestError。
 * 关键约束：全部调用参数化传参、不拼接 SQL；RDB 显式使用 GATEWAY 接入模式；写函数返回 {ok,data|code,message} 并在此统一解包。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { ProductRequestError } from './response'
import type {
    CustomerAddressDeleteInput,
    CustomerAddressDeleteResult,
    CustomerAddressItem,
    CustomerAddressListResult,
    CustomerAddressUpsertInput,
    MallCategoryResult,
    MallDetailResult,
    MallFreightTemplateItem,
    MallFreightTemplateListResult,
    MallFreightTemplateUpsertInput,
    MallHomeResult,
} from '../../../modules/mall/mall.contracts'
import type {
    ProductAftersaleTemplateItem,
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
    PublicAttributeItem,
    PublicBrandItem,
    PublicCategoryItem,
    PublicProductDetail,
    PublicProductItem,
    PublicReviewItem,
    ReviewAuditInput,
    ReviewListInput,
    ReviewListResult,
    ReviewReplyInput,
    ReviewStatsResult,
} from '../../../modules/product/product.contracts'
import type { ProductFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    NOT_FOUND: 404,
    FORBIDDEN: 403,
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
    categoryList(tenantId: number): Promise<ProductCategoryItem[]>
    categoryUpsert(tenantId: number, payload: Record<string, unknown>): Promise<{ id: number }>
    categoryDelete(tenantId: number, categoryId: number): Promise<{ id: number }>
    brandList(
        tenantId: number,
        keyword: string,
        page: number,
        pageSize: number,
    ): Promise<{ items: ProductBrandItem[]; total: number }>
    brandActive(tenantId: number): Promise<Array<{ id: number; name: string; image: string | null }>>
    brandUpsert(tenantId: number, payload: ProductBrandUpsertInput): Promise<{ id: number }>
    brandDelete(tenantId: number, brandId: number): Promise<{ id: number }>
    attributeGroupList(tenantId: number, keyword: string): Promise<ProductAttributeGroupItem[]>
    attributeGroupUpsert(tenantId: number, payload: Record<string, unknown>): Promise<{ id: number }>
    attributeGroupDelete(tenantId: number, groupId: number): Promise<{ id: number }>
    attributeList(
        tenantId: number,
        groupId: number | null,
        keyword: string,
        status: number | null,
    ): Promise<ProductAttributeItem[]>
    attributeUpsert(tenantId: number, payload: ProductAttributeUpsertInput): Promise<{ id: number }>
    attributeDelete(tenantId: number, attributeId: number): Promise<{ id: number }>
    attributeValueUpsert(tenantId: number, payload: ProductAttributeValueUpsertInput): Promise<{ id: number }>
    attributeValueDelete(tenantId: number, valueId: number): Promise<{ id: number }>
    categoryAttributeList(tenantId: number, categoryId: number): Promise<ProductCategoryAttributeItem[]>
    categoryAttributeUpsert(tenantId: number, payload: ProductCategoryAttributeUpsertInput): Promise<{ id: number }>
    categoryAttributeDelete(tenantId: number, bindingId: number): Promise<{ id: number }>
    spuAttributeSet(tenantId: number, spuId: number, items: ProductSpuAttributeInput[]): Promise<{ count: number }>
    productList(tenantId: number, query: Record<string, unknown>): Promise<ProductListResult<ProductItem>>
    productGet(tenantId: number, publicId: string): Promise<ProductDetail | null>
    productUpsert(tenantId: number, operator: string, payload: Record<string, unknown>): Promise<{ id: number }>
    productDelete(tenantId: number, spuId: number): Promise<{ id: number }>
    productStatus(tenantId: number, spuId: number, status: number): Promise<{ id: number; status: number }>
    productClone(tenantId: number, spuId: number): Promise<{ id: number }>
    saveFull(
        tenantId: number,
        operator: string,
        payload: Record<string, unknown>,
        skus: ProductSkuInput[] | null,
        attributes: ProductSpuAttributeInput[] | null,
    ): Promise<{ id: number }>
    spuAftersaleGet(tenantId: number, spuId: number): Promise<{ id: number | null } | null>
    priceLogs(
        tenantId: number,
        spuId: number | null,
        page: number,
        pageSize: number,
    ): Promise<{ items: ProductPriceLogItem[]; total: number }>
    skuBatchReplace(
        tenantId: number,
        spuId: number,
        operator: string,
        skus: ProductSkuInput[],
    ): Promise<{ count: number }>
    skuTemplateList(tenantId: number): Promise<ProductSkuTemplateItem[]>
    skuTemplateUpsert(tenantId: number, payload: ProductSkuTemplateUpsertInput): Promise<{ id: number }>
    skuTemplateDelete(tenantId: number, id: number): Promise<{ id: number }>
    aftersaleTemplateList(tenantId: number, keyword: string): Promise<ProductAftersaleTemplateItem[]>
    publicCategories(tenantId: number): Promise<PublicCategoryItem[]>
    publicBrands(tenantId: number): Promise<PublicBrandItem[]>
    publicProductsList(
        tenantId: number,
        query: Record<string, unknown>,
    ): Promise<{ items: PublicProductItem[]; total: number; page: number; pageSize: number }>
    publicProductGet(tenantId: number, spuId: number): Promise<PublicProductDetail | null>
    publicAttributes(tenantId: number): Promise<PublicAttributeItem[]>
    mallHome(tenantId: number, query: Record<string, unknown>): Promise<MallHomeResult>
    mallCategory(tenantId: number, query: Record<string, unknown>): Promise<MallCategoryResult>
    mallDetail(tenantId: number, spuId: number): Promise<MallDetailResult>
    mallFreightTemplateList(tenantId: number): Promise<MallFreightTemplateListResult>
    mallFreightTemplateUpsert(
        tenantId: number,
        payload: MallFreightTemplateUpsertInput,
    ): Promise<MallFreightTemplateItem>
    customerAddressList(tenantId: number, customerId: number): Promise<CustomerAddressListResult>
    customerAddressUpsert(tenantId: number, payload: CustomerAddressUpsertInput): Promise<CustomerAddressItem>
    customerAddressDelete(tenantId: number, payload: CustomerAddressDeleteInput): Promise<CustomerAddressDeleteResult>
    reviewList(tenantId: number, query: ReviewListInput): Promise<ReviewListResult>
    reviewAudit(tenantId: number, input: ReviewAuditInput): Promise<{ id: number; status: number }>
    reviewReply(tenantId: number, input: ReviewReplyInput): Promise<{ reviewId: number; content: string }>
    reviewStats(tenantId: number, spuId: number): Promise<ReviewStatsResult>
    reviewPublicList(tenantId: number, spuId: number, limit: number): Promise<PublicReviewItem[]>
    customerReviewCreate(
        tenantId: number,
        payload: {
            customerId: number
            orderId: number
            spuId: number
            skuId: number
            rating: number
            content: string
            moderationLevel: string
        },
    ): Promise<unknown>
    customerReviewFollowUp(
        tenantId: number,
        payload: { customerId: number; reviewId: number; content: string; moderationLevel: string },
    ): Promise<unknown>
    sensitiveCheck(tenantId: number, text: string): Promise<{ level: string }>
    memberConsentUpsert(
        tenantId: number,
        payload: { customerId: number; consentType: string; version: string; agreed: boolean },
    ): Promise<unknown>
    memberConsentList(tenantId: number, customerId: number): Promise<unknown>
    memberDataExport(tenantId: number, customerId: number): Promise<unknown>
    memberAnonymize(tenantId: number, customerId: number): Promise<unknown>
    stockState(tenantId: number, spuId: number): Promise<{ spuId: number; stockState: string } | null>
    dailyLoginClaim(tenantId: number, customerId: number): Promise<unknown>
    favoriteToggle(tenantId: number, payload: Record<string, unknown>): Promise<unknown>
    favoriteList(tenantId: number, query: Record<string, unknown>): Promise<unknown>
    viewHistoryAdd(tenantId: number, payload: Record<string, unknown>): Promise<unknown>
    viewHistoryList(tenantId: number, query: Record<string, unknown>): Promise<unknown>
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
        mallHome: (tenantId, query) => write('mall_home', { p_tenant_id: tenantId, p_query: query }),
        mallCategory: (tenantId, query) => write('mall_category', { p_tenant_id: tenantId, p_query: query }),
        mallDetail: (tenantId, spuId) => write('mall_detail', { p_tenant_id: tenantId, p_spu_id: spuId }),
        mallFreightTemplateList: (tenantId) =>
            write('mall_freight_template_list', { p_tenant_id: tenantId }),
        mallFreightTemplateUpsert: (tenantId, payload) =>
            write('mall_freight_template_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        customerAddressList: (tenantId, customerId) =>
            write('customer_address_list', { p_tenant_id: tenantId, p_customer_id: customerId }),
        customerAddressUpsert: (tenantId, payload) =>
            write('customer_address_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        customerAddressDelete: (tenantId, payload) =>
            write('customer_address_delete', { p_tenant_id: tenantId, p_payload: payload }),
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
        productGet: (tenantId, publicId) => readNullable('product_get', { p_tenant_id: tenantId, p_public_id: publicId }),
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

        skuTemplateList: (tenantId) => read('product_sku_template_list', { p_tenant_id: tenantId }),
        skuTemplateUpsert: (tenantId, payload) =>
            write('product_sku_template_upsert', { p_tenant_id: tenantId, p_payload: payload }),
        skuTemplateDelete: (tenantId, id) => write('product_sku_template_delete', { p_tenant_id: tenantId, p_id: id }),

        aftersaleTemplateList: (tenantId, keyword) =>
            read('product_aftersale_template_list', { p_tenant_id: tenantId, p_keyword: keyword }),
        reviewList: (tenantId, query) => read('review_list', { p_tenant_id: tenantId, p_query: query }),
        reviewAudit: (tenantId, input) => write('review_audit', { p_tenant_id: tenantId, p_payload: input }),
        reviewReply: (tenantId, input) =>
            write('review_reply_upsert', { p_tenant_id: tenantId, p_payload: input }),
        reviewStats: (tenantId, spuId) => read('review_stats', { p_tenant_id: tenantId, p_spu_id: spuId }),
        reviewPublicList: (tenantId, spuId, limit) =>
            write('review_public_list', { p_tenant_id: tenantId, p_spu_id: spuId, p_limit: limit }),
        customerReviewCreate: (tenantId, payload) =>
            write('mall_customer_review_create', {
                p_tenant_id: tenantId,
                p_customer_id: payload.customerId,
                p_order_id: payload.orderId,
                p_spu_id: payload.spuId,
                p_sku_id: payload.skuId,
                p_rating: payload.rating,
                p_content: payload.content,
                p_moderation_level: payload.moderationLevel,
            }),
        customerReviewFollowUp: (tenantId, payload) =>
            write('mall_customer_review_follow_up', {
                p_tenant_id: tenantId,
                p_customer_id: payload.customerId,
                p_review_id: payload.reviewId,
                p_content: payload.content,
                p_moderation_level: payload.moderationLevel,
            }),
        sensitiveCheck: async (tenantId, text) => {
            const value = await read<unknown>('sensitive_word_check', { p_tenant_id: tenantId, p_text: text })
            if (!isRecord(value)) throw new Error('内容安全检测返回结构异常')
            return { level: typeof value['level'] === 'string' ? value['level'] : 'PASS' }
        },
        memberConsentUpsert: (tenantId, payload) =>
            write('member_consent_upsert', {
                p_tenant_id: tenantId,
                p_customer_id: payload.customerId,
                p_consent_type: payload.consentType,
                p_version: payload.version,
                p_agreed: payload.agreed,
            }),
        memberConsentList: (tenantId, customerId) =>
            read('member_consent_list', { p_tenant_id: tenantId, p_customer_id: customerId }),
        memberDataExport: (tenantId, customerId) =>
            call('member_data_export', { p_tenant_id: tenantId, p_customer_id: customerId }),
        memberAnonymize: (tenantId, customerId) =>
            write('member_anonymize', { p_tenant_id: tenantId, p_customer_id: customerId }),
        stockState: (tenantId, spuId) =>
            readNullable('mall_stock_state', { p_tenant_id: tenantId, p_spu_id: spuId }),
        dailyLoginClaim: (tenantId, customerId) =>
            write('credit_campaign_claim', {
                p_tenant_id: tenantId,
                p_payload: { campaignCode: 'DAILY_LOGIN', customerId },
            }),
        favoriteToggle: (tenantId, payload) => write('favorite_toggle', { p_tenant_id: tenantId, p_payload: payload }),
        favoriteList: (tenantId, query) => call('favorite_list', { p_tenant_id: tenantId, p_query: query }),
        viewHistoryAdd: (tenantId, payload) => write('view_history_add', { p_tenant_id: tenantId, p_payload: payload }),
        viewHistoryList: (tenantId, query) => write('view_history_list', { p_tenant_id: tenantId, p_query: query }),
    }
}
