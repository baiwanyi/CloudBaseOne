/**
 * 日志查询服务：入参校验、分页筛选、详情读取、CSV 导出与保留期清理。
 * 复用约定：参数校验使用 zod，数据访问经 log-store，CSV 序列化经 csv，不直接触碰数据库。
 * 关键约束：仅返回白名单 DTO；导出列受白名单约束且记录上限 10000 条；清理不向前端开放删除端点。
 */
import { z } from 'zod'
import type {
    LogExportResult,
    LoginAlertDto,
    LoginLogListResult,
    LogListResult,
    OperationLogDto,
} from '@packages/contracts'
import { LOG_COLLECTIONS, createLazyApp, type CloudBaseAppConfig, type LazyApp } from '@packages/fn'
import { getConfig } from './config'
import { LOG_CSV_COLUMNS, LOG_QUERY_LIMITS } from './constants'
import { buildExportFilename, toCsv } from './csv'
import {
    cleanupExpiredLogs,
    fetchSystemLogsForExport,
    getSystemLogDetail,
    queryActiveAlerts,
    queryLoginLogs,
    querySystemLogs,
    type LogFilter,
    type LoginLogFilter,
} from './log-store'
import { SystemRequestError } from './response'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'

const logQuerySchema = z.object({
    type: z.enum(['operation', 'error', 'security']).optional(),
    ip: z.string().trim().max(64).optional(),
    startDate: z.string().trim().max(64).optional(),
    endDate: z.string().trim().max(64).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    pageSize: z.coerce
        .number()
        .int()
        .min(1)
        .max(LOG_QUERY_LIMITS.maxPageSize)
        .default(LOG_QUERY_LIMITS.defaultPageSize),
})

const loginQuerySchema = z.object({
    username: z.string().trim().max(128).optional(),
    ip: z.string().trim().max(64).optional(),
    startDate: z.string().trim().max(64).optional(),
    endDate: z.string().trim().max(64).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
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
    if (!Number.isFinite(parsed)) throw new SystemRequestError(400, 'PARAMS_INVALID', `${field} 格式无效`)
    return parsed
}

function parseQuery<T extends z.ZodTypeAny>(schema: T, request: CloudFunctionRequest): z.output<T> {
    const parsed = schema.safeParse(request.query)
    if (!parsed.success) throw new SystemRequestError(400, 'PARAMS_INVALID', '查询参数不合法')
    return parsed.data
}

export function parseSystemLogQuery(request: CloudFunctionRequest): LogFilter {
    const data = parseQuery(logQuerySchema, request)
    return {
        type: data.type,
        ip: data.ip,
        startDate: parseTimestamp(data.startDate, 'startDate'),
        endDate: parseTimestamp(data.endDate, 'endDate'),
        page: data.page,
        pageSize: data.pageSize,
    }
}

export function parseLoginLogQuery(request: CloudFunctionRequest): LoginLogFilter {
    const data = parseQuery(loginQuerySchema, request)
    return {
        username: data.username,
        ip: data.ip,
        startDate: parseTimestamp(data.startDate, 'startDate'),
        endDate: parseTimestamp(data.endDate, 'endDate'),
        page: data.page,
        pageSize: data.pageSize,
    }
}

export async function listSystemLogs(filter: LogFilter): Promise<LogListResult> {
    const result = await querySystemLogs(getConfig, filter)
    return { list: result.list, total: result.total, page: filter.page, pageSize: filter.pageSize }
}

export async function readSystemLogDetail(id: string): Promise<OperationLogDto> {
    const detail = await getSystemLogDetail(getConfig, id)
    if (detail === null) throw new SystemRequestError(404, 'NOT_FOUND', '日志不存在')
    return detail
}

export async function exportSystemLogsCsv(filter: LogFilter): Promise<LogExportResult> {
    const rows = await fetchSystemLogsForExport(getConfig, filter)
    const records: Record<string, unknown>[] = rows.map((row) => ({
        createdAt: row.createdAt,
        type: row.type,
        action: row.action,
        module: row.module,
        route: row.route,
        status: row.status,
        ip: row.ip,
        message: row.message,
    }))
    return { csv: toCsv(LOG_CSV_COLUMNS, records), filename: buildExportFilename() }
}

export async function listLoginLogs(filter: LoginLogFilter): Promise<LoginLogListResult> {
    const result = await queryLoginLogs(getConfig, filter)
    return { list: result.list, total: result.total, page: filter.page, pageSize: filter.pageSize }
}

export async function listActiveAlerts(): Promise<readonly LoginAlertDto[]> {
    return queryActiveAlerts(getConfig)
}

/** 保留期清理：由定时任务调用，删除过期系统日志与访问日志 */
export async function cleanupLogsByRetention(
    retentionMonths = 6,
    config: () => CloudBaseAppConfig = getConfig,
): Promise<number> {
    const cutoff = Date.now() - retentionMonths * 30 * 24 * 60 * 60 * 1000
    return cleanupExpiredLogs(config, cutoff)
}

/** 确保日志集合存在：供初始化脚本调用 */
export async function ensureLogCollections(): Promise<void> {
    const lazy: LazyApp = createLazyApp(getConfig)
    const database = lazy.getDatabase()
    for (const name of Object.values(LOG_COLLECTIONS)) {
        try {
            await database.createCollection(name)
        } catch (error) {
            const message = error instanceof Error ? error.message : ''
            if (!/table\s+exist|already\s+exist|已存在/iu.test(message)) throw error
        }
    }
}
