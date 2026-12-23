/**
 * 登录日志前端服务：登录记录分页与活跃告警查询。
 * 复用约定：走 @apps/utils 统一请求内核并解析 V4 包络；GET 请求显式携带 CSRF 头。
 * 关键约束：仅展示脱敏 DTO，不传输或缓存用户原始凭证。
 */
import { getCsrfToken, request } from '@apps/utils'
import type { LoginAlertDto, LoginLogListResult } from '@packages/contracts'

export interface LoginLogQueryInput {
    readonly username?: string
    readonly ip?: string
    readonly startDate?: string
    readonly endDate?: string
    readonly page?: number
    readonly pageSize?: number
}

function buildQuery(params: object): string {
    const search = new URLSearchParams()
    for (const [key, value] of Object.entries(params)) {
        if (typeof value === 'string' || typeof value === 'number') {
            if (value !== '') search.set(key, String(value))
        }
    }
    const text = search.toString()
    return text.length > 0 ? `?${text}` : ''
}

function csrfHeaders(): Record<string, string> {
    const token = getCsrfToken()
    return token === null ? {} : { 'x-csrf-token': token }
}

export const loginLogService = {
    list: (input: LoginLogQueryInput, signal?: AbortSignal): Promise<LoginLogListResult> =>
        request<LoginLogListResult>(`/system/login-logs${buildQuery(input)}`, {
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
