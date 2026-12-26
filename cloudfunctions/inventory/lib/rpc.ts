/**
 * 库存 RPC 端口：把库存域的 PostgREST 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数，与 product 同构；写入错误转 InventoryRequestError。
 * 关键约束：全部调用参数化传参、不拼接 SQL；RDB 显式使用 GATEWAY 接入模式；写函数返回 {ok,data|code,message} 并统一解包。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { InventoryRequestError } from './response'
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
} from '../../../modules/inventory/inventory.contracts'
import type { InventoryFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    NOT_FOUND: 404,
    STORE_NOT_FOUND: 404,
    SKU_NOT_FOUND: 404,
    FORBIDDEN: 403,
    CONFLICT: 409,
    INSUFFICIENT_STOCK: 422,
    RECIPE_MISSING: 422,
}

function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new InventoryRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value.data as TData
}

/** RPC 调用端口：生产由 CloudBase SDK 实现，测试注入内存实现 */
export interface InventoryRpc {
    storeList(tenantId: number): Promise<{ items: InventoryStoreItem[] }>
    stockList(tenantId: number, query: StockListInput): Promise<StockListResult>
    stockGet(tenantId: number, skuId: number, storeId?: number): Promise<StockDetail | null>
    stockInbound(tenantId: number, input: StockInboundInput, operator: string): Promise<StockInboundResult>
    stockAdjust(tenantId: number, input: StockAdjustInput, operator: string): Promise<StockAdjustResult>
    stockLogs(tenantId: number, query: StockLogListInput): Promise<StockLogListResult>
    stockAlerts(tenantId: number, query: StockAlertListInput): Promise<StockAlertListResult>
    skuOptions(
        tenantId: number,
        query: { itemType?: string; keyword?: string },
    ): Promise<{ items: InventorySkuOption[] }>
    stockEstimate(tenantId: number, input: StockEstimateInput): Promise<StockEstimateResult>
    recipeGet(tenantId: number, productSkuId: number): Promise<RecipeDetail | null>
    recipeUpsert(tenantId: number, input: RecipeUpsertInput): Promise<RecipeUpsertResult>
    recipeDelete(tenantId: number, productSkuId: number): Promise<RecipeDeleteResult>
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: InventoryFunctionConfig): InventoryRpc {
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
    const write = async <T>(fn: string, args: Record<string, unknown>): Promise<T> =>
        expectWrite<T>(await call(fn, args))

    return {
        storeList: (tenantId) => read('inventory_store_list', { p_tenant_id: tenantId }),
        stockList: (tenantId, query) => read('inventory_stock_list', { p_tenant_id: tenantId, p_query: query }),
        stockGet: (tenantId, skuId, storeId) =>
            readNullable('inventory_stock_get', {
                p_tenant_id: tenantId,
                p_store_id: storeId ?? null,
                p_sku_id: skuId,
            }),
        stockInbound: (tenantId, input, operator) =>
            write('inventory_stock_inbound', {
                p_tenant_id: tenantId,
                p_store_id: input.storeId ?? null,
                p_sku_id: input.skuId,
                p_quantity: input.quantity,
                p_unit_cost_cents: input.unitCostCents,
                p_supplier: input.supplier ?? null,
                p_operator: operator,
            }),
        stockAdjust: (tenantId, input, operator) =>
            write('inventory_stock_adjust', {
                p_tenant_id: tenantId,
                p_store_id: input.storeId ?? null,
                p_sku_id: input.skuId,
                p_stock_qty: input.stockQty,
                p_reason: input.reason,
                p_operator: operator,
            }),
        stockLogs: (tenantId, query) =>
            read('inventory_stock_logs', { p_tenant_id: tenantId, p_query: query }),
        stockAlerts: (tenantId, query) =>
            read('inventory_stock_alerts', { p_tenant_id: tenantId, p_query: query }),
        skuOptions: (tenantId, query) =>
            read('inventory_sku_options', { p_tenant_id: tenantId, p_query: query }),
        stockEstimate: (tenantId, input) =>
            write('inventory_stock_estimate', {
                p_tenant_id: tenantId,
                p_store_id: input.storeId ?? null,
                p_product_sku_id: input.productSkuId,
            }),
        recipeGet: (tenantId, productSkuId) =>
            readNullable('recipe_get', { p_tenant_id: tenantId, p_product_sku_id: productSkuId }),
        recipeUpsert: (tenantId, input) => write('recipe_upsert', { p_tenant_id: tenantId, p_payload: input }),
        recipeDelete: (tenantId, productSkuId) =>
            write('recipe_delete', { p_tenant_id: tenantId, p_product_sku_id: productSkuId }),
    }
}
