/**
 * 系统配置常量：集合名、缓存参数、限额与公开白名单。
 * 复用约定：集合名集中声明，业务模块不得自行拼接字符串；限额与 webianone-react P0 契约一致。
 * 关键约束：公开白名单是匿名读取的唯一入口，非白名单键静默忽略以阻断枚举。
 */

export const OPTION_COLLECTIONS = {
    options: 'cb_options',
    auditLogs: 'cb_options_audit_logs',
} as const

export const OPTION_LIMITS = {
    keyMinLength: 1,
    keyMaxLength: 128,
    valueMaxBytes: 64 * 1024,
    batchKeysMax: 100,
    batchEntriesMax: 50,
    defaultCacheTtlMs: 30_000,
    cacheMaxEntries: 500,
    auditRetentionMs: 30 * 24 * 60 * 60 * 1000,
} as const

export const PUBLIC_OPTION_KEYS: readonly string[] = [
    'site_appname',
    'site_author',
    'site_email',
    'site_description',
    'site_keywords',
    'page_size',
    'cloudbase_env_id',
    'retention_policy',
]

export const OPTION_ACTIONS = {
    listGrouped: 'admin.options.listGrouped',
    get: 'admin.options.get',
    create: 'admin.options.create',
    update: 'admin.options.update',
    remove: 'admin.options.delete',
    toggleStatus: 'admin.options.toggleStatus',
    batch: 'public.options.batch',
    internalGet: 'internal.options.get',
} as const

export type OptionAction = (typeof OPTION_ACTIONS)[keyof typeof OPTION_ACTIONS]
