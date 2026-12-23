/**
 * 日志查询共享契约：系统日志、登录日志、告警与分页结果的前端 DTO。
 * 复用约定：前后端均从 @packages/contracts 具名导入，禁止各自内联字段结构。
 * 关键约束：DTO 为白名单视图，仅含脱敏后的标量字段；不暴露文档原文或凭证。
 */

export type SystemLogType = 'operation' | 'error' | 'security'

export type LogTabType = SystemLogType | 'login'

export interface OperationLogDto {
    readonly id: string
    readonly type: SystemLogType
    readonly requestId: string
    readonly action: string
    readonly module: string
    readonly targetId: string | null
    readonly route: string
    readonly ip: string | null
    readonly status: number
    readonly message: string | null
    readonly before: unknown
    readonly after: unknown
    readonly createdAt: string
}

export interface LogListResult {
    readonly list: readonly OperationLogDto[]
    readonly total: number
    readonly page: number
    readonly pageSize: number
}

export interface LoginLogDto {
    readonly id: string
    readonly userId: string | null
    readonly username: string | null
    readonly ip: string | null
    readonly userAgent: string | null
    readonly deviceFingerprint: string | null
    readonly status: number
    readonly failureReason: string | null
    readonly type: number
    readonly createdAt: string
}

export interface LoginLogListResult {
    readonly list: readonly LoginLogDto[]
    readonly total: number
    readonly page: number
    readonly pageSize: number
}

export interface LoginAlertDto {
    readonly type: 'ip'
    readonly value: string
    readonly reason: string
    readonly clientIp: string | null
    readonly createdAt: string
}

export interface LogExportResult {
    readonly csv: string
    readonly filename: string
}

export interface AuditRunResult {
    readonly status: 'executed' | 'skipped'
    readonly scanned: number
    readonly alerted: boolean
    readonly lastRunAt: number
}
