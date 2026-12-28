/**
 * 系统运维日志服务：入参解析、分页列表、详情读取、CSV 导出与导出审计（PG 运维日志）。
 * 复用约定：查询经 ops-rpc 调用 operation_log_list / operation_log_get / log_export_audit_create，CSV 序列化经 csv。
 * 关键约束：仅返回白名单 DTO；导出必须显式确认且列受白名单约束、最多 10000 行并写入审计记录。
 */
import { z } from 'zod'
import { DEFAULT_TENANT_ID } from '@packages/contracts'
import type { LogExportResult, LogListResult, OperationLogDetailDto, SystemLogType } from '@packages/contracts'
import { runWithExportCredit, type CreditClient } from '@business-credit'
import { getConfig } from './config'
import { LOG_CSV_COLUMNS, LOG_QUERY_LIMITS } from './constants'
import { buildExportFilename, toCsv } from './csv'
import { createSystemOpsRpc, type SystemOpsRpc } from './ops-rpc'
import { SystemRequestError } from './response'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'

export interface SystemLogFilter {
    readonly type?: SystemLogType
    readonly keyword?: string
    readonly ip?: string
    readonly userId?: string
    readonly fromTime?: number
    readonly toTime?: number
    readonly page: number
    readonly pageSize: number
}

const logQuerySchema = z.object({
    type: z.enum(['operation', 'error', 'security']).optional(),
    keyword: z.string().trim().max(128).optional(),
    ip: z.string().trim().max(64).optional(),
    userId: z.string().trim().max(128).optional(),
    startDate: z.string().trim().max(64).optional(),
    endDate: z.string().trim().max(64).optional(),
    page: z.coerce.number().int().min(1).max(10000).default(1),
    pageSize: z.coerce
        .number()
        .int()
        .min(1)
        .max(LOG_QUERY_LIMITS.maxPageSize)
        .default(LOG_QUERY_LIMITS.defaultPageSize),
})

function parseTimestamp(value: string | undefined, field: string): number | undefined {
    if (value === undefined || value.length === 0) return undefined
    const parsed = /^\d+$/u.test(value) ? Number(value) : Date.parse(value)
    if (!Number.isFinite(parsed) || parsed <= 0) {
        throw new SystemRequestError(400, 'PARAMS_INVALID', `${field} 格式无效`)
    }
    return parsed
}

function parseQuery<T extends z.ZodTypeAny>(schema: T, request: CloudFunctionRequest): z.output<T> {
    const parsed = schema.safeParse(request.query)
    if (!parsed.success) throw new SystemRequestError(400, 'PARAMS_INVALID', '查询参数不合法')
    return parsed.data
}

export function parseSystemLogQuery(request: CloudFunctionRequest): SystemLogFilter {
    const data = parseQuery(logQuerySchema, request)
    const fromTime = parseTimestamp(data.startDate, 'startDate')
    const toTime = parseTimestamp(data.endDate, 'endDate')
    return {
        ...(data.type === undefined ? {} : { type: data.type }),
        ...(data.keyword === undefined || data.keyword.length === 0 ? {} : { keyword: data.keyword }),
        ...(data.ip === undefined || data.ip.length === 0 ? {} : { ip: data.ip }),
        ...(data.userId === undefined || data.userId.length === 0 ? {} : { userId: data.userId }),
        ...(fromTime === undefined ? {} : { fromTime }),
        ...(toTime === undefined ? {} : { toTime }),
        page: data.page,
        pageSize: data.pageSize,
    }
}

/** 导出查询：必须显式携带 confirmed=true|1，否则拒绝 */
export function parseSystemLogExportQuery(request: CloudFunctionRequest): SystemLogFilter {
    const confirmed = request.query['confirmed']
    if (confirmed !== 'true' && confirmed !== '1') {
        throw new SystemRequestError(400, 'CONFIRM_REQUIRED', '导出需显式确认')
    }
    return parseSystemLogQuery(request)
}

function filterForAudit(filter: SystemLogFilter): Record<string, unknown> {
    return {
        ...(filter.type === undefined ? {} : { type: filter.type }),
        ...(filter.keyword === undefined ? {} : { keyword: filter.keyword }),
        ...(filter.ip === undefined ? {} : { ip: filter.ip }),
        ...(filter.userId === undefined ? {} : { userId: filter.userId }),
        ...(filter.fromTime === undefined ? {} : { fromTime: filter.fromTime }),
        ...(filter.toTime === undefined ? {} : { toTime: filter.toTime }),
    }
}

export async function listSystemLogs(
    filter: SystemLogFilter,
    rpc: SystemOpsRpc = createSystemOpsRpc(getConfig()),
): Promise<LogListResult> {
    const result = await rpc.operationLogList(DEFAULT_TENANT_ID, filter)
    return { list: result.items, total: result.total, page: result.page, pageSize: result.pageSize }
}

export async function readSystemLogDetail(
    id: string,
    rpc: SystemOpsRpc = createSystemOpsRpc(getConfig()),
): Promise<OperationLogDetailDto> {
    if (!/^\d+$/u.test(id)) throw new SystemRequestError(400, 'PARAMS_INVALID', '日志 ID 不合法')
    const parsedId = Number(id)
    if (!Number.isSafeInteger(parsedId) || parsedId <= 0) {
        throw new SystemRequestError(400, 'PARAMS_INVALID', '日志 ID 不合法')
    }
    const detail = await rpc.operationLogGet(DEFAULT_TENANT_ID, parsedId)
    if (detail === null) throw new SystemRequestError(404, 'NOT_FOUND', '日志不存在')
    return detail
}

export async function exportSystemLogsCsv(
    filter: SystemLogFilter,
    operator: string,
    rpc: SystemOpsRpc = createSystemOpsRpc(getConfig()),
    credit: CreditClient | null = null,
): Promise<LogExportResult> {
    return runWithExportCredit(
        {
            credit,
            eventType: 'export',
            operator,
            fingerprint: JSON.stringify(filter),
            action: 'system/logs/export',
        },
        async () => {
            const result = await rpc.operationLogList(DEFAULT_TENANT_ID, {
                ...filter,
                page: 1,
                pageSize: LOG_QUERY_LIMITS.exportMaxRows,
            })
            const rows = result.items
            const records: Record<string, unknown>[] = rows.map((row) => ({
                createdAt: row.createdAt,
                type: row.type,
                userId: row.userId,
                userName: row.userName,
                module: row.module,
                action: row.action,
                targetId: row.targetId,
                apiMethod: row.apiMethod,
                apiPath: row.apiPath,
                pageUrl: row.pageUrl,
                ip: row.ip,
                message: row.message,
            }))
            await rpc.logExportAuditCreate(DEFAULT_TENANT_ID, operator, filterForAudit(filter), rows.length)
            return { csv: toCsv(LOG_CSV_COLUMNS, records), filename: buildExportFilename() }
        },
    )
}
