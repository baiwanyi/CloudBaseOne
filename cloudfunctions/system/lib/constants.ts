/**
 * 日志查询常量：动作名、分页上限与 CSV 导出白名单。
 * 复用约定：集合名与保留期统一取自 @packages/fn，本模块只声明查询侧契约。
 * 关键约束：CSV 字段必须在白名单内，防止导出非预期字段；导出上限与审计行数一致。
 */

export const SYSTEM_ACTIONS = {
    logList: 'system.log.list',
    logDetail: 'system.log.detail',
    logExport: 'system.log.export',
    auditRun: 'system.audit.run',
    snapshotList: 'admin.snapshot.list',
    snapshotDetail: 'admin.snapshot.detail',
    snapshotCreate: 'admin.snapshot.create',
    snapshotRestore: 'admin.snapshot.restore',
    snapshotDelete: 'admin.snapshot.delete',
    snapshotDaily: 'internal.snapshot.daily',
    publicHealth: 'public.system.health',
    publicOpenapi: 'public.system.openapi',
    apiUsage: 'admin.api.usage',
} as const

export const LOG_QUERY_LIMITS = {
    maxPageSize: 100,
    defaultPageSize: 20,
    exportMaxRows: 10000,
    exportRateQps: 5 / 60,
    exportRateBurst: 5,
} as const

export const LOG_CSV_COLUMNS: readonly string[] = [
    'createdAt',
    'type',
    'userId',
    'userName',
    'module',
    'action',
    'targetId',
    'apiMethod',
    'apiPath',
    'pageUrl',
    'ip',
    'message',
]
