/**
 * 日志查询前端服务：系统日志分页、详情与 CSV 导出。
 * 复用约定：走 @apps/utils 统一请求内核并解析 V4 包络；GET 请求显式携带 CSRF 头以通过会话鉴权。
 * 关键约束：查询参数按白名单序列化，前端不持有管理密钥，不直连数据库集合。
 */
import { getCsrfToken, request } from '@apps/utils'
import type { AuditRunResult, LogExportResult, LogListResult, OperationLogDto, SystemLogType } from '@packages/contracts'

export interface LogQueryInput {
    readonly type?: SystemLogType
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

export const systemService = {
    list: (input: LogQueryInput, signal?: AbortSignal): Promise<LogListResult> =>
        request<LogListResult>(`/system/logs${buildQuery(input)}`, {
            method: 'GET',
            ...(signal === undefined ? {} : { signal }),
            headers: csrfHeaders(),
        }),

    detail: (id: string, signal?: AbortSignal): Promise<OperationLogDto> =>
        request<OperationLogDto>(`/system/logs/${encodeURIComponent(id)}`, {
            method: 'GET',
            ...(signal === undefined ? {} : { signal }),
            headers: csrfHeaders(),
        }),

    exportCsv: (input: LogQueryInput): Promise<LogExportResult> =>
        request<LogExportResult>(`/system/logs/export${buildQuery(input)}`, {
            method: 'GET',
            headers: csrfHeaders(),
        }),

    runAudit: (signal?: AbortSignal): Promise<AuditRunResult> =>
        request<AuditRunResult>('/system/audit/run', {
            method: 'POST',
            ...(signal === undefined ? {} : { signal }),
            headers: csrfHeaders(),
        }),
}
