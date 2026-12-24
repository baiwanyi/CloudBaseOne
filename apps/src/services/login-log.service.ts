/**
 * 登录日志前端服务：登录记录分页与活跃告警查询。
 * 复用约定：走 @apps/utils 统一请求内核并解析 V4 包络；GET 请求显式携带 CSRF 头。
 * 关键约束：仅展示脱敏 DTO，不传输或缓存用户原始凭证。
 */
import { buildQuery, csrfHeaders, request, type QueryEntry } from '@apps/utils'
import type { LoginAlertDto, LoginLogListResult } from '@packages/contracts'

export interface LoginLogQueryInput {
    readonly username?: string
    readonly ip?: string
    readonly startDate?: string
    readonly endDate?: string
    readonly page?: number
    readonly pageSize?: number
}

function toQueryEntries(input: LoginLogQueryInput): QueryEntry[] {
    return [
        ['username', input.username],
        ['ip', input.ip],
        ['startDate', input.startDate],
        ['endDate', input.endDate],
        ['page', input.page],
        ['pageSize', input.pageSize],
    ]
}

export const loginLogService = {
    list: (input: LoginLogQueryInput, signal?: AbortSignal): Promise<LoginLogListResult> =>
        request<LoginLogListResult>(`/system/login-logs${buildQuery(toQueryEntries(input))}`, {
            method: 'GET',
            ...(signal === undefined ? {} : { signal }),
            headers: csrfHeaders(),
        }),

    alerts: (signal?: AbortSignal): Promise<{ list: readonly LoginAlertDto[] }> =>
        request<{ list: readonly LoginAlertDto[] }>('/system/login-logs/alerts', {
            method: 'GET',
            ...(signal === undefined ? {} : { signal }),
            headers: csrfHeaders(),
        }),
}
