/**
 * 日志查询共享契约：系统日志、登录日志与分页结果的前端 DTO。
 * 复用约定：前后端均从 @packages/contracts 具名导入，禁止各自内联字段结构。
 * 关键约束：DTO 为白名单视图，仅含脱敏后的标量字段；不暴露文档原文或凭证。
 */

export type SystemLogType = 'operation' | 'error' | 'security'

export type LogTabType = SystemLogType | 'login'

export type LoginType = 'PASSWORD' | 'WECHAT'

export type LoginLogStatus = 'SUCCESS' | 'FAILED'

/** 操作/错误/安全日志列表项：PG operation_log 白名单视图 */
export interface OperationLogDto {
    readonly id: number
    readonly type: SystemLogType
    readonly userId: string | null
    readonly userName: string | null
    readonly module: string
    readonly action: string
    readonly targetId: string | null
    readonly apiMethod: string | null
    readonly apiPath: string | null
    readonly pageUrl: string | null
    readonly ip: string | null
    readonly message: string
    readonly createdAt: string
}

/** 日志详情：前后 Diff 已在服务端完成敏感字段掩码 */
export interface OperationLogDetailDto extends OperationLogDto {
    readonly beforeJson: Record<string, unknown> | null
    readonly afterJson: Record<string, unknown> | null
}

export interface LogListResult {
    readonly list: readonly OperationLogDto[]
    readonly total: number
    readonly page: number
    readonly pageSize: number
}

/** 登录流水项：经 /auth/admin/loginLogs 返回的 cbos.tenant_userlogin_log 白名单视图 */
export interface LoginLogDto {
    readonly id: number
    readonly userName: string
    readonly ip: string | null
    readonly loginType: LoginType
    readonly status: LoginLogStatus
    readonly failureReason: string | null
    readonly createdAt: number
}

export interface LoginLogListResult {
    readonly list: readonly LoginLogDto[]
    readonly total: number
    readonly page: number
    readonly pageSize: number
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
