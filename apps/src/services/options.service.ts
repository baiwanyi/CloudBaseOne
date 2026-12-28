/**
 * 系统配置服务：封装公开批量读取与会话鉴权的管理端点调用。
 * 复用约定：走 @apps/utils 统一请求内核，解析 V4 包络；管理端点携带 HttpOnly Cookie 与 CSRF Token。
 * 关键约束：公开端点不下发管理凭据；管理端点不持有任何管理密钥，仅凭会话 Cookie + CSRF 调用；secret 明文不落前端。
 */
import { requestWithTenant, type ServiceRequestOptions } from '@apps/utils'
import type { OptionValueTypeName } from '@packages/contracts'

export type PublicOptionValues = Record<string, string | null>

/** 新增配置项请求体，与后端 createSchema 对齐 */
export interface CreateOptionInput {
    key: string
    value: string
    group?: string
    valueType?: OptionValueTypeName
    defaultValue?: string
    candidates?: readonly string[]
    desc?: string
    encrypt?: boolean
    isPublic?: boolean
}

/** 管理端配置项 DTO，与后端 OptionDto 对齐 */
export interface OptionDto {
    key: string
    value: string
    valueType: OptionValueTypeName
    group: string
    desc: string | null
    defaultValue?: string
    candidates?: readonly string[]
    status: number
    isEncrypted: boolean
    version: number
}

/** 管理端分组配置映射 */
export type OptionGroupMap = Record<string, OptionDto[]>

export type OptionHistoryAction = 'create' | 'update' | 'toggle' | 'delete' | 'rollback'

/** 配置历史记录项，与后端 config_history_list 输出对齐 */
export interface OptionHistoryItem {
    id: number
    key: string
    action: OptionHistoryAction
    oldValue: string | null
    newValue: string | null
    oldVersion: number | null
    newVersion: number | null
    operator: string | null
    createdAt: number
}

export interface OptionHistoryListResult {
    total: number
    list: OptionHistoryItem[]
}

/** 导出配置项：加密配置 value 为空字符串，同名导入将覆盖更新 */
export interface OptionExportItem {
    key: string
    value: string
    valueType: OptionValueTypeName
    group: string
    desc: string | null
    defaultValue?: string
    candidates?: readonly string[]
    status: number
    encrypt: boolean
    version: number
}

export interface OptionImportResult {
    created: number
    updated: number
    unchanged: number
}

export interface TestConnectionResult {
    reachable: boolean
    status: number | null
    latencyMs: number
    message: string
}

/** 配置端点通用 POST：自动携带租户标识，会话凭据由统一请求内核注入 */
function callOptions<T>(path: string, body: Record<string, unknown>, options?: ServiceRequestOptions): Promise<T> {
    return requestWithTenant<T>('/options', path, body, options)
}

/** 批量读取公开白名单配置：非白名单与 secret 键由后端静默忽略 */
export function fetchPublicOptions(
    keys: readonly string[],
    options?: ServiceRequestOptions,
): Promise<PublicOptionValues> {
    return callOptions<PublicOptionValues>('/public/batch', { keys }, options)
}

/** 管理端配置服务：全部经会话 Cookie + CSRF 鉴权，前端不持有任何管理密钥 */
export const optionsAdminService = {
    listGrouped: (options?: ServiceRequestOptions): Promise<{ groups: OptionGroupMap }> =>
        callOptions('/admin/list', {}, options),

    get: (key: string, options?: ServiceRequestOptions): Promise<{ key: string; value: string }> =>
        callOptions('/admin/get', { key }, options),

    create: (input: CreateOptionInput, options?: ServiceRequestOptions): Promise<{ option: OptionDto }> =>
        callOptions('/admin/create', { ...input }, options),

    update: (key: string, value: string, version: number, options?: ServiceRequestOptions): Promise<{ option: OptionDto }> =>
        callOptions('/admin/update', { key, value, version }, options),

    remove: (key: string, options?: ServiceRequestOptions): Promise<{ key: string }> =>
        callOptions('/admin/delete', { key }, options),

    toggle: (key: string, version: number, options?: ServiceRequestOptions): Promise<{ option: OptionDto }> =>
        callOptions('/admin/toggle', { key, version }, options),

    history: (
        key?: string,
        limit = 20,
        offset = 0,
        options?: ServiceRequestOptions,
    ): Promise<OptionHistoryListResult> =>
        callOptions(
            '/admin/history',
            { ...(key === undefined || key.length === 0 ? {} : { key }), limit, offset },
            options,
        ),

    rollback: (
        historyId: number,
        options?: ServiceRequestOptions,
    ): Promise<{ option: OptionDto; changed: boolean }> =>
        callOptions('/admin/rollback', { historyId }, options),

    exportAll: (options?: ServiceRequestOptions): Promise<{ items: OptionExportItem[] }> =>
        callOptions('/admin/export', {}, options),

    importItems: (items: readonly unknown[], options?: ServiceRequestOptions): Promise<OptionImportResult> =>
        callOptions('/admin/import', { items }, options),

    testConnection: (url: string, options?: ServiceRequestOptions): Promise<TestConnectionResult> =>
        callOptions('/admin/test-connection', { url }, options),

    listPublicKeys: (options?: ServiceRequestOptions): Promise<{ keys: string[] }> =>
        callOptions('/admin/public-keys', { action: 'list' }, options),

    setPublicKey: (
        action: 'grant' | 'revoke',
        key: string,
        options?: ServiceRequestOptions,
    ): Promise<{ key: string; action: 'grant' | 'revoke' }> =>
        callOptions('/admin/public-keys', { action, key }, options),
}
