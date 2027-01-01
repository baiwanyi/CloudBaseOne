/**
 * 系统配置常量：缓存参数、限额与公开白名单。
 * 复用约定：配置持久化经 PG config RPC，本模块只声明缓存、限额与公开键集合。
 * 关键约束：公开白名单是匿名读取的唯一入口，非白名单键静默忽略以阻断枚举。
 */
import { IMAGE_PROCESS_OPTION_KEYS, THUMBNAIL_SIZE_OPTION_KEYS } from '@packages/contracts'

export const OPTION_LIMITS = {
    keyMinLength: 1,
    keyMaxLength: 128,
    valueMaxBytes: 64 * 1024,
    batchKeysMax: 100,
    batchEntriesMax: 50,
    defaultCacheTtlMs: 30_000,
    cacheMaxEntries: 500,
} as const

export const PUBLIC_OPTION_KEYS: readonly string[] = [
    'site_appname',
    'site_slogan',
    'site_author',
    'site_copyright',
    'site_description',
    'site_keywords',
    'default_lang',
    ...IMAGE_PROCESS_OPTION_KEYS,
    ...THUMBNAIL_SIZE_OPTION_KEYS,
]

export const OPTION_ACTIONS = {
    listGrouped: 'admin.options.listGrouped',
    get: 'admin.options.get',
    create: 'admin.options.create',
    update: 'admin.options.update',
    remove: 'admin.options.delete',
    toggleStatus: 'admin.options.toggleStatus',
    history: 'admin.options.history',
    rollback: 'admin.options.rollback',
    exportOptions: 'admin.options.export',
    importOptions: 'admin.options.import',
    testConnection: 'admin.options.testConnection',
    publicKeys: 'admin.options.publicKeys',
    batch: 'public.options.batch',
    publicCatalog: 'public.options.catalog',
    publicSchema: 'public.options.schema',
    internalGet: 'internal.options.get',
    seed: 'internal.options.seed',
} as const
