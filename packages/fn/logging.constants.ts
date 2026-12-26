/**
 * 日志与审计公共常量：集合名、保留期与脱敏上限集中声明。
 * 复用约定：各云函数与共享日志能力统一从本模块取用，禁止自行拼接集合名字符串。
 * 关键约束：失败队列与审计运行记录保留在文档库集合；操作/错误/安全日志已落 PG，不再使用旧集合名。
 */

export const LOG_COLLECTIONS = {
    failedQueue: 'cb_audit_failed_queue',
    auditRunLogs: 'cb_audit_run_logs',
} as const

export const LOG_LIMITS = {
    textMaxLength: 512,
    userAgentMaxLength: 256,
    redactDepth: 5,
    redactStringMaxLength: 64,
    exportRateQps: 5 / 60,
    exportRateBurst: 5,
    auditIntervalMs: 24 * 60 * 60 * 1000,
    auditRunRetentionMs: 30 * 24 * 60 * 60 * 1000,
} as const
