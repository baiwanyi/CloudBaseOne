/**
 * 日志与审计公共常量：集合名、保留期与脱敏上限集中声明。
 * 复用约定：各云函数与共享日志能力统一从本模块取用，禁止自行拼接集合名字符串。
 * 关键约束：集合名沿用 cb_ 前缀与 ADMINONLY 语义；失败队列不可自动过期，需保留待人工排查。
 */

export const LOG_COLLECTIONS = {
    accessLogs: 'cb_access_logs',
    operationLogs: 'cb_operation_logs',
    loginLogs: 'cb_login_logs',
    loginAlerts: 'cb_login_alerts',
    failedQueue: 'cb_audit_failed_queue',
    auditRunLogs: 'cb_audit_run_logs',
} as const

export const LOG_LIMITS = {
    accessRetentionMs: 30 * 24 * 60 * 60 * 1000,
    operationRetentionMs: 6 * 30 * 24 * 60 * 60 * 1000,
    loginAlertRetentionMs: 60 * 60 * 1000,
    textMaxLength: 512,
    userAgentMaxLength: 256,
    redactDepth: 5,
    redactStringMaxLength: 64,
    exportRateQps: 5 / 60,
    exportRateBurst: 5,
    auditIntervalMs: 24 * 60 * 60 * 1000,
    auditRunRetentionMs: 30 * 24 * 60 * 60 * 1000,
} as const
