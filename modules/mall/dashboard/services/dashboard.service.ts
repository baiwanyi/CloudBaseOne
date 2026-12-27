/**
 * 经营看板服务端点：封装单请求预拉取聚合与统计/预估查询。
 * 复用约定：经 @apps/utils 的 requestWithTenant 访问 /dashboard 管理端点，响应已由 V4 包络解包。
 * 关键约束：内部日聚合与预估触发端点仅定时任务调用，不暴露到前端服务层。
 */
import { requestWithTenant } from '@apps/utils'
import type { DashboardPrefetchResult, DailyStatItem, ForecastSnapshotItem } from '../../../../cloudfunctions/dashboard/dashboard.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/dashboard', path, Object.fromEntries(Object.entries(body)))
}

export const dashboardService = {
    prefetch: (): Promise<DashboardPrefetchResult> => call('/dashboard/admin/prefetch'),
    stats: (): Promise<{ items: DailyStatItem[] }> => call('/dashboard/admin/stats'),
    forecast: (): Promise<{ items: ForecastSnapshotItem[] }> => call('/dashboard/admin/forecast'),
}
