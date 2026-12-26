/**
 * 经营看板契约：声明单请求预拉取、经营统计、预估与内部触发端点及聚合 DTO。
 * 复用约定：本模块只含类型与常量，端点路径含 /dashboard 网关前缀；由 cloudfunctions/dashboard 与 Web 端共用。
 * 关键约束：金额整数分，预拉取在服务端一次聚合多域数据，内部触发端点仅服务端调用。
 */

/** 经营看板端点相对路径 */
export const DashboardEndpoint = {
    PREFETCH: '/dashboard/admin/prefetch',
    STATS: '/dashboard/admin/stats',
    FORECAST: '/dashboard/admin/forecast',
    INTERNAL_DAILY_STATS_SNAPSHOT: '/dashboard/internal/daily-stats/snapshot',
    INTERNAL_FORECAST_GENERATE: '/dashboard/internal/forecast/generate',
    INTERNAL_ALERT_RAISE: '/dashboard/internal/alert/raise',
} as const

/** 经营日统计项 */
export interface DailyStatItem {
    statDate: string
    orderCount: number
    paidAmountCents: number
    refundCents: number
}

/** 预估快照项 */
export interface ForecastSnapshotItem {
    id: number
    forecastDate: string
    horizonDays: number
    predictedAmountCents: number
    actualAmountCents: number | null
    modelVersion: string
}

/** 分析告警项 */
export interface AnalysisAlertItem {
    id: number
    alertType: string
    severity: 'INFO' | 'WARN' | 'CRITICAL'
    message: string
    status: 0 | 1
    handledBy: string | null
    createdAt: string
}

/** 单请求预拉取聚合结果 */
export interface DashboardPrefetchResult {
    dailyStats: DailyStatItem[]
    forecasts: ForecastSnapshotItem[]
    alerts: AnalysisAlertItem[]
    sceneStats: Array<{
        statDate: string
        sceneCode: string
        visitCount: number
        orderCount: number
        amountCents: number
    }>
}
