/**
 * 日志查询常量：动作名、分页上限与 CSV 导出白名单。
 * 复用约定：集合名与保留期统一取自 @cloudbaseone/fn，本模块只声明查询侧契约。
 * 关键约束：CSV 字段必须在白名单内，防止导出非预期文档字段。
 */

export const SYSTEM_ACTIONS = {
    logList: 'system.log.list',
    logDetail: 'system.log.detail',
    logExport: 'system.log.export',
    loginLogList: 'system.loginLog.list',
    loginAlerts: 'system.loginAlert.list',
    auditRun: 'system.audit.run',
} as const

export const LOG_QUERY_LIMITS = {
    maxPageSize: 100,
    defaultPageSize: 20,
    exportBatchSize: 1000,
    exportRateQps: 5 / 60,
    exportRateBurst: 5,
} as const

export const LOG_CSV_COLUMNS: readonly string[] = [
    'createdAt',
    'type',
    'action',
    'module',
    'route',
    'status',
    'ip',
    'message',
]
