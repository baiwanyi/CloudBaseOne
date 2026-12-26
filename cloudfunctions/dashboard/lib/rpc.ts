/**
 * 经营看板 RPC 端口：把日聚合、预估快照、分析告警与场景统计函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RdbService 以 GATEWAY 模式调用 public 下 SECURITY DEFINER 函数；
 * 写函数统一解包 {ok, data|code, message}。
 * 关键约束：全部参数化传参、不拼接 SQL；租户由守卫注入，不接受客户端传入。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { DashboardRequestError } from './response'
import type { DashboardFunctionConfig } from './config'

const WRITE_STATUS: Readonly<Record<string, number>> = {
    VALIDATION: 400,
    NOT_FOUND: 404,
    CONFLICT: 409,
}

export interface DashboardRpc {
    dailyStatsList(tenantId: number, limit: number): Promise<unknown>
    forecastSnapshotList(tenantId: number, limit: number): Promise<unknown>
    analysisAlertList(tenantId: number, query: Record<string, unknown>): Promise<unknown>
    sceneDailyStatsList(tenantId: number, limit: number): Promise<unknown>
    dailyStatsSnapshot(tenantId: number, date: string): Promise<unknown>
    forecastSnapshotGenerate(tenantId: number, date: string, horizonDays: number): Promise<unknown>
    analysisAlertRaise(tenantId: number, input: Record<string, unknown>): Promise<unknown>
}

function expectWrite<TData>(value: unknown): TData {
    if (!isRecord(value) || typeof value.ok !== 'boolean') throw new Error('RPC 写入返回结构异常')
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const message = typeof value.message === 'string' && value.message.length > 0 ? value.message : '操作失败'
        throw new DashboardRequestError(WRITE_STATUS[code] ?? 400, code, message)
    }
    return value['data'] as TData
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: DashboardFunctionConfig): DashboardRpc {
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
    const read = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> => {
        const value = await call(fn, args)
        if (value === null || value === undefined) throw new Error(`RPC ${fn} 返回空结果`)
        return value as TData
    }
    const write = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> =>
        expectWrite<TData>(await call(fn, args))

    return {
        dailyStatsList: (tenantId, limit) => read('daily_stats_list', { p_tenant_id: tenantId, p_limit: limit }),
        forecastSnapshotList: (tenantId, limit) =>
            read('forecast_snapshot_list', { p_tenant_id: tenantId, p_limit: limit }),
        analysisAlertList: (tenantId, query) =>
            write('analysis_alert_list', { p_tenant_id: tenantId, p_query: query }),
        sceneDailyStatsList: (tenantId, limit) =>
            read('scene_daily_stats_list', { p_tenant_id: tenantId, p_limit: limit }),
        dailyStatsSnapshot: (tenantId, date) =>
            write('daily_stats_snapshot', { p_tenant_id: tenantId, p_date: date }),
        forecastSnapshotGenerate: (tenantId, date, horizonDays) =>
            write('forecast_snapshot_generate', {
                p_tenant_id: tenantId,
                p_forecast_date: date,
                p_horizon_days: horizonDays,
            }),
        analysisAlertRaise: (tenantId, input) =>
            write('analysis_alert_raise', { p_tenant_id: tenantId, p_payload: input }),
    }
}
