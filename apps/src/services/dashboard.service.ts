/**
 * 仪表盘数据服务：读取网关内存指标快照与 CloudBase 套餐用量。
 * 复用约定：统一走 @apps/utils 的请求内核与 V4 包络解包，GET 请求显式携带 CSRF 头通过会话鉴权。
 * 关键约束：端点路径取自 @packages/contracts 常量，前端不持有管理 API 密钥，不直连 TCB 管理接口。
 */
import { buildQuery, csrfHeaders, request } from '@apps/utils'
import { DashboardEndpoint } from '@packages/contracts'
import type { CloudbaseInfoData, MetricsSnapshot } from '@packages/contracts'

export const dashboardService = {
    monitor: (signal?: AbortSignal): Promise<MetricsSnapshot> =>
        request<MetricsSnapshot>(DashboardEndpoint.MONITOR, {
            method: 'GET',
            ...(signal === undefined ? {} : { signal }),
            headers: csrfHeaders(),
        }),

    packageUsage: (force: boolean, signal?: AbortSignal): Promise<CloudbaseInfoData> =>
        request<CloudbaseInfoData>(
            `${DashboardEndpoint.PACKAGE_USAGE}${buildQuery([['force', force ? '1' : undefined]])}`,
            {
                method: 'GET',
                ...(signal === undefined ? {} : { signal }),
                headers: csrfHeaders(),
            },
        ),
}
