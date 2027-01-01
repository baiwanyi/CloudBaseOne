/**
 * 仪表盘数据服务：读取网关指标快照、CloudBase 套餐用量、存活探测与用户小部件偏好。
 * 复用约定：统一走 @apps/utils 的请求内核与 V4 包络解包，Bearer 令牌由请求层从 CloudBase Auth 注入。
 * 关键约束：端点路径取自 @packages/contracts 常量，前端不持有管理 API 密钥，不直连 TCB 管理接口；偏好端点只读写当前登录用户配置。
 */
import { buildQuery, request } from '@apps/utils'
import { AuthEndpoint, DashboardEndpoint } from '@packages/contracts'
import type { CloudbaseInfoData, DashboardPreferences, MetricsSnapshot } from '@packages/contracts'

export const dashboardService = {
    monitor: (signal?: AbortSignal): Promise<MetricsSnapshot> =>
        request<MetricsSnapshot>(DashboardEndpoint.MONITOR, {
            method: 'GET',
            ...(signal === undefined ? {} : { signal }),
        }),

    packageUsage: (force: boolean, signal?: AbortSignal): Promise<CloudbaseInfoData> =>
        request<CloudbaseInfoData>(
            `${DashboardEndpoint.PACKAGE_USAGE}${buildQuery([['force', force ? '1' : undefined]])}`,
            {
                method: 'GET',
                ...(signal === undefined ? {} : { signal }),
            },
        ),

        health: (signal?: AbortSignal): Promise<{ status: string; timestamp: string }> =>
            request<{ status: string; timestamp: string }>(DashboardEndpoint.HEALTH, {
                method: 'POST',
                timeout: 4000,
                ...(signal === undefined ? {} : { signal }),
            }),

    getPreferences: (signal?: AbortSignal): Promise<DashboardPreferences> =>
        request<DashboardPreferences>(AuthEndpoint.DASHBOARD_PREFERENCES_GET, {
            method: 'POST',
            body: '{}',
            ...(signal === undefined ? {} : { signal }),
        }),

    savePreferences: (preferences: DashboardPreferences): Promise<DashboardPreferences> =>
        request<DashboardPreferences>(AuthEndpoint.DASHBOARD_PREFERENCES_SAVE, {
            method: 'POST',
            body: JSON.stringify(preferences),
        }),
}
