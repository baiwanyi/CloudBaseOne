/**
 * 日志查询存储适配：系统日志、登录日志与告警的只读查询及保留期清理。
 * 复用约定：经 @packages/fn 的 createLazyApp 访问文档库，集合名与保留期集中取自常量。
 * 关键约束：返回白名单 DTO，不暴露 _expireAt 等内部字段；清理仅按时间戳删除过期文档，不提供前端删除端点。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { DatabaseService } from 'cloudsdkone'
import type { LoginAlertDto, LoginLogDto, OperationLogDto, SystemLogType } from '@packages/contracts'
import { LOG_COLLECTIONS, createLazyApp, type CloudBaseAppConfig, type LazyApp } from '@packages/fn'
import { LOG_QUERY_LIMITS } from './constants'

export interface LogFilter {
    readonly type?: SystemLogType
    readonly ip?: string
    readonly startDate?: number
    readonly endDate?: number
    readonly page: number
    readonly pageSize: number
}

export interface LoginLogFilter {
    readonly username?: string
    readonly ip?: string
    readonly startDate?: number
    readonly endDate?: number
    readonly page: number
    readonly pageSize: number
}

let lazyApp: LazyApp | null = null

function getDatabase(config: () => CloudBaseAppConfig): DatabaseService {
    if (lazyApp === null) lazyApp = createLazyApp(config)
    return lazyApp.getDatabase()
}

function readString(raw: Record<string, unknown>, key: string): string | null {
    const value = raw[key]
    return typeof value === 'string' && value.length > 0 ? value : null
}

function readNumber(raw: Record<string, unknown>, key: string): number {
    const value = raw[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function toOperationLogDto(raw: Record<string, unknown>): OperationLogDto {
    const type = raw['type']
    return {
        id: typeof raw['_id'] === 'string' ? raw['_id'] : (readString(raw, 'requestId') ?? ''),
        type: type === 'error' || type === 'security' ? type : 'operation',
        requestId: readString(raw, 'requestId') ?? '',
        action: readString(raw, 'action') ?? '',
        module: readString(raw, 'module') ?? '',
        targetId: readString(raw, 'targetId'),
        route: readString(raw, 'route') ?? '',
        ip: readString(raw, 'ip'),
        status: readNumber(raw, 'status'),
        message: readString(raw, 'message'),
        before: isRecord(raw['before']) || Array.isArray(raw['before']) ? raw['before'] : null,
        after: isRecord(raw['after']) || Array.isArray(raw['after']) ? raw['after'] : null,
        createdAt: String(readNumber(raw, 'timestamp')),
    }
}

function mapLoginLogType(value: unknown): number {
    if (value === 3) return 3
    if (value === 2) return 2
    return 1
}

function toLoginLogDto(raw: Record<string, unknown>): LoginLogDto {
    const status = raw['status']
    return {
        id: typeof raw['_id'] === 'string' ? raw['_id'] : (readString(raw, 'requestId') ?? ''),
        userId: readString(raw, 'uid'),
        username: readString(raw, 'username'),
        ip: readString(raw, 'clientIp'),
        userAgent: readString(raw, 'userAgent'),
        deviceFingerprint: readString(raw, 'deviceFingerprint'),
        status: status === 'success' ? 1 : 0,
        failureReason: readString(raw, 'failureReason'),
        type: mapLoginLogType(raw['type']),
        createdAt: String(readNumber(raw, 'timestamp')),
    }
}

function buildTimestampCondition(startDate?: number, endDate?: number): Record<string, unknown> | undefined {
    if (startDate === undefined && endDate === undefined) return undefined
    const condition: Record<string, unknown> = {}
    if (startDate !== undefined) condition['$gte'] = startDate
    if (endDate !== undefined) condition['$lte'] = endDate
    return condition
}

function matchesIp(dto: { ip: string | null }, ip?: string): boolean {
    return ip === undefined || dto.ip === ip
}

/** 分页查询系统日志 */
export async function querySystemLogs(
    config: () => CloudBaseAppConfig,
    filter: LogFilter,
): Promise<{ readonly list: readonly OperationLogDto[]; readonly total: number }> {
    const database = getDatabase(config)
    const condition: Record<string, unknown> = {}
    if (filter.type !== undefined) condition['type'] = filter.type
    const timestamp = buildTimestampCondition(filter.startDate, filter.endDate)
    if (timestamp !== undefined) condition['timestamp'] = timestamp
    const query = database.collection(LOG_COLLECTIONS.operationLogs).where(condition)
    const count = await query.count()
    const page = await query
        .orderBy('timestamp', 'desc')
        .skip((filter.page - 1) * filter.pageSize)
        .limit(filter.pageSize)
        .get()
    const mapped = page.data.map(toOperationLogDto).filter((item) => matchesIp(item, filter.ip))
    return { list: mapped, total: count.total }
}

/** 单条系统日志详情 */
export async function getSystemLogDetail(
    config: () => CloudBaseAppConfig,
    id: string,
): Promise<OperationLogDto | null> {
    const result = await getDatabase(config).collection(LOG_COLLECTIONS.operationLogs).doc(id).get()
    const raw = result.data[0]
    return raw === undefined ? null : toOperationLogDto(raw)
}

/** 按 _id 游标分批拉取用于 CSV 导出 */
export async function fetchSystemLogsForExport(
    config: () => CloudBaseAppConfig,
    filter: Omit<LogFilter, 'page' | 'pageSize'>,
): Promise<readonly OperationLogDto[]> {
    const database = getDatabase(config)
    const condition: Record<string, unknown> = {}
    if (filter.type !== undefined) condition['type'] = filter.type
    const timestamp = buildTimestampCondition(filter.startDate, filter.endDate)
    if (timestamp !== undefined) condition['timestamp'] = timestamp
    const collected: OperationLogDto[] = []
    let cursor: string | undefined
    while (collected.length < 10000) {
        const queryCondition: Record<string, unknown> =
            cursor === undefined ? { ...condition } : { ...condition, _id: { $gt: cursor } }
        const page = await database
            .collection(LOG_COLLECTIONS.operationLogs)
            .where(queryCondition)
            .orderBy('_id', 'asc')
            .limit(LOG_QUERY_LIMITS.exportBatchSize)
            .get()
        if (page.data.length === 0) break
        for (const raw of page.data) {
            const dto = toOperationLogDto(raw)
            if (matchesIp(dto, filter.ip)) collected.push(dto)
        }
        if (page.data.length < LOG_QUERY_LIMITS.exportBatchSize) break
        const lastId = page.data[page.data.length - 1]?.['_id']
        if (typeof lastId !== 'string' || lastId === cursor) break
        cursor = lastId
    }
    return collected
}

/** 分页查询登录日志 */
export async function queryLoginLogs(
    config: () => CloudBaseAppConfig,
    filter: LoginLogFilter,
): Promise<{ readonly list: readonly LoginLogDto[]; readonly total: number }> {
    const database = getDatabase(config)
    const condition: Record<string, unknown> = {}
    const timestamp = buildTimestampCondition(filter.startDate, filter.endDate)
    if (timestamp !== undefined) condition['timestamp'] = timestamp
    const query = database.collection(LOG_COLLECTIONS.loginLogs).where(condition)
    const count = await query.count()
    const page = await query
        .orderBy('timestamp', 'desc')
        .skip((filter.page - 1) * filter.pageSize)
        .limit(filter.pageSize)
        .get()
    const mapped = page.data
        .map(toLoginLogDto)
        .filter(
            (item) =>
                (filter.ip === undefined || item.ip === filter.ip) &&
                (filter.username === undefined || item.username === filter.username),
        )
    return { list: mapped, total: count.total }
}

/** 查询 1 小时窗口内的活跃告警 */
export async function queryActiveAlerts(config: () => CloudBaseAppConfig): Promise<readonly LoginAlertDto[]> {
    const cutoff = Date.now() - 60 * 60 * 1000
    const page = await getDatabase(config)
        .collection(LOG_COLLECTIONS.loginAlerts)
        .where({ timestamp: { $gte: cutoff } })
        .orderBy('timestamp', 'desc')
        .limit(100)
        .get()
    return page.data.map((raw): LoginAlertDto => ({
        type: 'ip',
        value: readString(raw, 'clientIp') ?? readString(raw, 'key') ?? '',
        reason: readString(raw, 'reason') ?? 'ip_blocked',
        clientIp: readString(raw, 'clientIp'),
        createdAt: String(readNumber(raw, 'timestamp')),
    }))
}

/** 按保留期删除过期系统日志与访问日志 */
export async function cleanupExpiredLogs(config: () => CloudBaseAppConfig, cutoff: number): Promise<number> {
    const database = getDatabase(config)
    const condition = { timestamp: { $lt: cutoff } }
    const [operation, access] = await Promise.all([
        database.collection(LOG_COLLECTIONS.operationLogs).where(condition).remove(),
        database.collection(LOG_COLLECTIONS.accessLogs).where(condition).remove(),
    ])
    return operation.deleted + access.deleted
}
