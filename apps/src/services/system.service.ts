/**
 * 日志查询前端服务：系统日志分页、详情与 CSV 导出。
 * 复用约定：走 @apps/utils 统一请求内核并解析 V4 包络，Bearer 令牌由请求层从 CloudBase Auth 注入。
 * 关键约束：查询参数按白名单序列化，前端不持有管理密钥，不直连数据库集合。
 */
import { buildQuery, request, type QueryEntry } from '@apps/utils'
import type {
    AuditRunResult,
    LogExportResult,
    LogListResult,
    OperationLogDetailDto,
    SystemLogType,
} from '@packages/contracts'

export interface LogQueryInput {
    readonly type?: SystemLogType
    readonly keyword?: string
    readonly ip?: string
    readonly userId?: string
    readonly startDate?: string
    readonly endDate?: string
    readonly page?: number
    readonly pageSize?: number
}

function toQueryEntries(input: LogQueryInput): QueryEntry[] {
    return [
        ['type', input.type],
        ['keyword', input.keyword],
        ['ip', input.ip],
        ['userId', input.userId],
        ['startDate', input.startDate],
        ['endDate', input.endDate],
        ['page', input.page],
        ['pageSize', input.pageSize],
    ]
}

function toExportQueryEntries(input: LogQueryInput): QueryEntry[] {
    return [...toQueryEntries(input), ['confirmed', 'true']]
}

export const systemService = {
    list: (input: LogQueryInput, signal?: AbortSignal): Promise<LogListResult> =>
        request<LogListResult>(`/system/logs${buildQuery(toQueryEntries(input))}`, {
            method: 'GET',
            ...(signal === undefined ? {} : { signal }),
        }),

    detail: (id: number, signal?: AbortSignal): Promise<OperationLogDetailDto> =>
        request<OperationLogDetailDto>(`/system/logs/${id}`, {
            method: 'GET',
            ...(signal === undefined ? {} : { signal }),
        }),

    exportCsv: (input: LogQueryInput): Promise<LogExportResult> =>
        request<LogExportResult>(`/system/logs/export${buildQuery(toExportQueryEntries(input))}`, {
            method: 'GET',
        }),

    runAudit: (signal?: AbortSignal): Promise<AuditRunResult> =>
        request<AuditRunResult>('/system/audit/run', {
            method: 'POST',
            ...(signal === undefined ? {} : { signal }),
        }),
}
