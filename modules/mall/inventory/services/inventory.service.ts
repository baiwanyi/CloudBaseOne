/**
 * 库存模块服务层：封装库存列表、入库、盘点、流水、预警、SKU 选项、预估可售与配方调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /inventory 端点，响应已由 V4 包络解包。
 * 关键约束：成本与库存由服务端计算校验，前端不传 tenantId；配方保存生成新版本。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    InventorySkuOption,
    InventoryStoreItem,
    RecipeDeleteResult,
    RecipeDetail,
    RecipeUpsertInput,
    RecipeUpsertResult,
    StockAdjustInput,
    StockAdjustResult,
    StockAlertListInput,
    StockAlertListResult,
    StockDetail,
    StockEstimateInput,
    StockEstimateResult,
    StockInboundInput,
    StockInboundResult,
    StockListInput,
    StockListResult,
    StockLogListInput,
    StockLogListResult,
} from '../../../../cloudfunctions/inventory/inventory.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/inventory', path, Object.fromEntries(Object.entries(body)))
}

export const inventoryService = {
    listStores: (): Promise<{ items: InventoryStoreItem[] }> => call('/stores/list'),
    listStock: (input: StockListInput): Promise<StockListResult> => call('/stock/list', input),
    getStock: async (skuId: number, storeId?: number): Promise<StockDetail> => {
        const result = await call<{ item: StockDetail }>('/stock/get', {
            skuId,
            ...(storeId === undefined ? {} : { storeId }),
        })
        return result.item
    },
    inboundStock: (input: StockInboundInput): Promise<StockInboundResult> => call('/stock/inbound', input),
    adjustStock: (input: StockAdjustInput): Promise<StockAdjustResult> => call('/stock/adjust', input),
    listLogs: (input: StockLogListInput): Promise<StockLogListResult> => call('/stock/logs', input),
    listAlerts: (input: StockAlertListInput): Promise<StockAlertListResult> => call('/stock/alerts', input),
    listSkuOptions: (input: { itemType?: 'PRODUCT' | 'MATERIAL'; keyword?: string }): Promise<{
        items: InventorySkuOption[]
    }> => call('/stock/skus', input),
    estimateStock: (input: StockEstimateInput): Promise<StockEstimateResult> => call('/stock/estimate', input),
    getRecipe: async (productSkuId: number): Promise<RecipeDetail | null> => {
        const result = await call<{ item: RecipeDetail | null }>('/recipes/get', { productSkuId })
        return result.item
    },
    upsertRecipe: (input: RecipeUpsertInput): Promise<RecipeUpsertResult> => call('/recipes/upsert', input),
    deleteRecipe: (productSkuId: number): Promise<RecipeDeleteResult> =>
        call('/recipes/delete', { productSkuId }),
}
