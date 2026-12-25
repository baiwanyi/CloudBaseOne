/**
 * 商品域契约：声明商品、SKU、分类、品牌、属性与库存的前后端共享 DTO 与端点常量。
 * 复用约定：商品云函数与 modules/product 模块统一从此处取类型与路径，不各自内联字符串。
 * 关键约束：价格统一以两位小数字符串传输，避免浮点精度漂移；本模块只含类型与常量，禁止运行时依赖。
 */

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
    AFTERSALE_TEMPLATES_UPSERT: '/product/aftersale-templates/upsert',
    AFTERSALE_TEMPLATES_DELETE: '/product/aftersale-templates/delete',
    STOCK_LOOKUP: '/product/stock/lookup',
    STOCK_LOGS: '/product/stock/logs',
    STOCK_IN: '/product/stock/in',
    STOCK_ADJUST: '/product/stock/adjust',
    STOCK_DEDUCT: '/product/stock/deduct',
    STOCK_ROLLBACK: '/product/stock/rollback',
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
    price: string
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
    price: number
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
    title: string
    code: string | null
    categoryId: number | null
    categoryName: string | null
    brandId: number | null
    brandName: string | null
    summary: string | null
    suggestPrice: string
    hasSku: boolean
    cover: string | null
    images: string[]
    status: ProductSpuStatus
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
    suggestPrice?: number
    hasSku?: boolean
    cover?: string | null
    images?: string[]
    sort?: number
    status?: ProductStatus
    aftersaleTemplateId?: number | null
    skus?: ProductSkuInput[]
    attributes?: ProductSpuAttributeInput[]
}

/** 商品价格变更日志项 */
export interface ProductPriceLogItem {
    id: number
    spuId: number
    oldPrice: string
    newPrice: string
    operator: string | null
    createdAt: string
}

/** 库存项 */
export interface ProductStockItem {
    id: number
    stock: number
    code: string | null
    specName: string
    specValue: string
}

/** 库存流水项 */
export interface ProductStockLogItem {
    id: number
    skuId: number
    skuCode: string | null
    before: number
    after: number
    change: number
    type: number
    refId: string | null
    remark: string | null
    operator: string | null
    createdAt: string
}

/** 库存查询附带 SKU 摘要 */
export interface ProductStockSkuItem {
    id: number
    spuId: number
    specName: string
    specValue: string
    price: string
    stock: number
    code: string | null
}

/** 按 SKU 或商品编码查询库存的结果 */
export interface ProductStockLookupResult {
    skuStock: ProductStockItem
    spu: { id: number; title: string; skus: ProductStockSkuItem[] } | null
    matchedSku: ProductStockSkuItem | null
}

/** 库存调整入参（数量正数增加、负数减少） */
export interface ProductStockAdjustInput {
    skuId: number
    quantity: number
    remark?: string | null
}

/** 库存入库入参 */
export interface ProductStockInInput {
    skuId: number
    quantity: number
    remark?: string | null
}

/** 库存扣减入参（refId 用于幂等） */
export interface ProductStockDeductInput {
    skuId: number
    quantity: number
    refId: string
}

/** 库存回滚入参（按 refId 回补全部出库） */
export interface ProductStockRollbackInput {
    refId: string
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
export interface ProductAftersaleTemplateUpsertInput {
    id?: number
    title: string
    content: string
    sort?: number
    status?: ProductStatus
}

/** 对外公开只读端点：供小程序等外部程序调用，免会话、仅白名单字段 */
export const ProductPublicEndpoint = {
    CATEGORIES: '/product/public/categories',
    BRANDS: '/product/public/brands',
    PRODUCTS_LIST: '/product/public/products/list',
    PRODUCT_DETAIL: '/product/public/products/detail',
    ATTRIBUTES: '/product/public/attributes',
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
    suggestPrice: string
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
        price: string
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
