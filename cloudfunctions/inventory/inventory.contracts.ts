/**
 * 库存管理契约：声明库存、门店、SKU 选项、配方与预估可售的端点、权限码与 DTO。
 * 复用约定：本模块只含类型与常量，端点路径含 /inventory 网关前缀；由 cloudfunctions/inventory 与 modules/mall/mall/inventory 共用。
 * 关键约束：金额与成本为整数分，库存单位按 SKU 的 unit；预估可售仅提示，不锁定库存。
 */

/** 库存模块端点相对路径 */
export const InventoryEndpoint = {
    STORE_LIST: '/inventory/stores/list',
    STOCK_LIST: '/inventory/stock/list',
    STOCK_GET: '/inventory/stock/get',
    STOCK_INBOUND: '/inventory/stock/inbound',
    STOCK_ADJUST: '/inventory/stock/adjust',
    STOCK_LOGS: '/inventory/stock/logs',
    STOCK_ALERTS: '/inventory/stock/alerts',
    STOCK_ESTIMATE: '/inventory/stock/estimate',
    STOCK_SKUS: '/inventory/stock/skus',
    RECIPE_GET: '/inventory/recipes/get',
    RECIPE_UPSERT: '/inventory/recipes/upsert',
    RECIPE_DELETE: '/inventory/recipes/delete',
} as const

export type InventoryEndpointValue = (typeof InventoryEndpoint)[keyof typeof InventoryEndpoint]

/** 库存模块权限码 */
export const InventoryPermission = {
    READ: 'stock:read',
    UPDATE: 'stock:update',
} as const

/** 门店项 */
export interface InventoryStoreItem {
    id: number
    code: string
    name: string
    address: string
    phone: string
    businessHours: string
    status: 0 | 1
    createdAt: string
    updatedAt: string
}

/** SKU 选项（入库与配方选择用） */
export interface InventorySkuOption {
    id: number
    code: string | null
    specName: string
    spuTitle: string
    itemType: 'PRODUCT' | 'MATERIAL'
    useRecipe: boolean
    unit: string
}

/** 库存列表项 */
export interface StockItem {
    storeId: number
    skuId: number
    skuCode: string | null
    skuName: string
    spuTitle: string
    itemType: 'PRODUCT' | 'MATERIAL'
    unit: string
    useRecipe: boolean
    stockQty: number
    version: number
    unitCostCents: number
    stockWarningQty: number
    isLowStock: boolean
    updatedAt: string
}

/** 库存列表查询入参 */
export interface StockListInput {
    page?: number
    pageSize?: number
    keyword?: string
    lowStock?: boolean
    storeId?: number
}

/** 库存分页结果 */
export interface StockListResult {
    items: StockItem[]
    total: number
    page: number
    pageSize: number
}

/** 库存详情 */
export interface StockDetail {
    storeId: number
    skuId: number
    stockQty: number
    version: number
    unitCostCents: number
    stockWarningQty: number
    updatedAt: string
}

/** 库存流水类型 */
export type StockLogType =
    | 'SALE_DEDUCT'
    | 'REFUND_RESTORE'
    | 'CANCEL_RESTORE'
    | 'INBOUND'
    | 'STOCKTAKE_DIFF'
    | 'MANUAL_ADJUST'

export const STOCK_LOG_TYPE_LABELS: Readonly<Record<StockLogType, string>> = {
    SALE_DEDUCT: '销售扣减',
    REFUND_RESTORE: '退款回补',
    CANCEL_RESTORE: '取消回补',
    INBOUND: '入库',
    STOCKTAKE_DIFF: '盘点差异',
    MANUAL_ADJUST: '手工调整',
}

/** 库存流水项 */
export interface StockLogItem {
    id: number
    storeId: number
    skuId: number
    beforeQty: number
    afterQty: number
    changeQty: number
    type: StockLogType
    refId: string | null
    remark: string | null
    operator: string | null
    createdAt: string
}

/** 库存流水查询入参 */
export interface StockLogListInput {
    page?: number
    pageSize?: number
    storeId?: number
    skuId?: number
    type?: StockLogType
}

/** 库存流水分页结果 */
export interface StockLogListResult {
    items: StockLogItem[]
    total: number
    page: number
    pageSize: number
}

/** 库存预警状态 */
export type StockAlertStatus = 'OPEN' | 'RESOLVED'

export const STOCK_ALERT_STATUS_LABELS: Readonly<Record<StockAlertStatus, string>> = {
    OPEN: '待处理',
    RESOLVED: '已解决',
}

/** 库存预警/补货提醒项 */
export interface StockAlertItem {
    id: number
    storeId: number
    skuId: number
    alertType: 'LOW_STOCK' | 'OUT_OF_STOCK'
    currentQty: number
    warningQty: number
    suggestQty: number
    status: StockAlertStatus
    resolvedAt: string | null
    createdAt: string
}

/** 库存预警查询入参 */
export interface StockAlertListInput {
    page?: number
    pageSize?: number
    storeId?: number
    skuId?: number
    status?: StockAlertStatus
}

/** 库存预警分页结果 */
export interface StockAlertListResult {
    items: StockAlertItem[]
    total: number
    page: number
    pageSize: number
}

/** 入库入参：进货单价必填（整数分），总成本服务端计算 */
export interface StockInboundInput {
    skuId: number
    quantity: number
    unitCostCents: number
    supplier?: string | null
    storeId?: number
}

/** 入库结果 */
export interface StockInboundResult {
    inboundId: number
    logId: number
    storeId: number
    skuId: number
    beforeQty: number
    stockQty: number
    unitCostCents: number
    totalCostCents: number
    version: number
    resolvedAlerts: number
}

/** 盘点调整入参：直接设定库存，原因必填 */
export interface StockAdjustInput {
    skuId: number
    stockQty: number
    reason: string
    storeId?: number
}

/** 盘点调整结果 */
export interface StockAdjustResult {
    storeId: number
    skuId: number
    beforeQty: number
    stockQty: number
    changeQty: number
    logId?: number
    version: number
    isChanged: boolean
    alertStatus: 'NONE' | 'OPEN' | 'RESOLVED'
}

/** 预估可售入参 */
export interface StockEstimateInput {
    productSkuId: number
    storeId?: number
}

/** 预估可售结果：SELF 按自身库存，RECIPE 按配方物料最小可制作数 */
export interface StockEstimateResult {
    productSkuId: number
    storeId: number
    mode: 'SELF' | 'RECIPE'
    estimatedCapacity: number
    recipeVersion: number | null
    materialCount: number
}

/** 配方物料行 */
export interface RecipeItem {
    id?: number
    materialSkuId: number
    materialSkuCode: string | null
    materialSkuName: string
    unit: string
    quantity: number
}

/** 配方详情：version 为 0 表示无生效配方 */
export interface RecipeDetail {
    productSkuId: number
    version: number
    items: RecipeItem[]
}

/** 配方保存入参：保存后生成新版本并停用旧版本 */
export interface RecipeUpsertInput {
    productSkuId: number
    items: Array<{ materialSkuId: number; quantity: number; unit?: string }>
}

/** 配方保存结果 */
export interface RecipeUpsertResult {
    productSkuId: number
    version: number
    itemCount: number
}

/** 配方停用结果 */
export interface RecipeDeleteResult {
    productSkuId: number
    cleared: boolean
    disabledVersion: number | null
}
