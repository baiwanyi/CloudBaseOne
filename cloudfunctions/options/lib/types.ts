/**
 * 系统配置契约：定义值类型、读取边界、预设、存储文档与对外 DTO。
 * 复用约定：结构从 cloudbaseone 的 P0 契约迁移而来，字段语义保持一致；仅本函数内引用。
 * 关键约束：secret 类型加密落库，DTO 中恒为空串，明文不得跨网关下发。
 */

export type OptionValueType = 'string' | 'number' | 'select' | 'multi_select' | 'text' | 'secret'

export type OptionScope = 'public' | 'internal' | 'secret'

export interface OptionPreset {
    key: string
    group: string
    desc: string
    valueType: OptionValueType
    defaultValue?: string
    candidates?: readonly string[]
    encrypt: boolean
    scope: OptionScope
    cacheTtlMs?: number
    noCache?: boolean
}

export interface OptionDoc {
    _id?: string
    key: string
    value: string
    type: OptionValueType
    group: string
    desc: string | null
    defaultValue?: string
    candidates?: readonly string[]
    status: number
    isEncrypted: boolean
    isSystem: boolean
    version: number
    tenantId: number
    createdAt: number
    updatedAt: number
}

export interface OptionDto {
    key: string
    value: string
    valueType: OptionValueType
    group: string
    desc: string | null
    defaultValue?: string
    candidates?: readonly string[]
    status: number
    isEncrypted: boolean
    version: number
}

export type OptionGroupMap = Record<string, OptionDto[]>

export type OptionHistoryAction = 'create' | 'update' | 'toggle' | 'delete' | 'rollback'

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

export interface OptionRollbackResult {
    readonly doc: OptionDoc
    readonly changed: boolean
}

export interface OptionImportInput {
    key: string
    value: string
    valueType?: OptionValueType
    group?: string
    desc?: string | null
    defaultValue?: string | null
    candidates?: readonly string[]
    status?: number
    encrypt?: boolean
}

export interface OptionImportItem {
    key: string
    value: string
    valueType: OptionValueType
    group: string
    desc: string | null
    defaultValue: string | null
    candidates: readonly string[]
    status: number
    encrypt: boolean
}

export interface OptionImportResult {
    readonly created: number
    readonly updated: number
    readonly unchanged: number
}

export interface OptionExportItem {
    key: string
    value: string
    valueType: OptionValueType
    group: string
    desc: string | null
    defaultValue?: string
    candidates?: readonly string[]
    status: number
    encrypt: boolean
    version: number
}

export interface SaveOptionParams {
    key: string
    value: string
    valueType: OptionValueType
    group: string
    desc?: string
    version?: number
}

/** 公开配置项目录项：仅包含非加密白名单键的展示元数据 */
export interface PublicOptionCatalogItem {
    readonly key: string
    readonly group: string
    readonly desc: string
    readonly valueType: OptionValueType
    readonly defaultValue?: string
    readonly candidates?: readonly string[]
}

/** 公开配置项 JSON Schema 描述：供消费端生成表单与类型校验 */
export interface PublicOptionSchemaItem {
    readonly key: string
    readonly type: 'string' | 'number'
    readonly description: string
    readonly enum?: readonly string[]
    readonly default?: string
}
