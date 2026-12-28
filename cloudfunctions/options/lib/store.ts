/**
 * 系统配置存储适配：基于 PG config RPC（system_config / system_config_history）的唯一数据访问面。
 * 复用约定：RPC 调用复用 @packages/fn 的 createTenantRpcCaller；返回值按白名单字段收窄为 OptionDoc；
 * 写入的 version CAS 与历史记录由 RPC 事务内完成，operator 透传入 system_config_history。
 * 关键约束：所有调用强制传 tenantId；不存在返回 null、重复插入返回 false、CAS 冲突返回 0；存储异常上抛。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { createTenantRpcCaller, type RpcCaller } from '@packages/fn'
import { getConfig } from './config'
import { OPTION_LIMITS } from './constants'
import type { OptionDoc, OptionHistoryAction, OptionHistoryItem, OptionHistoryListResult, OptionImportItem, OptionRollbackResult, OptionValueType } from './types'

export interface QueryOptions {
    readonly orderByField?: string
    readonly orderDirection?: 'asc' | 'desc'
    readonly skip?: number
    readonly limit: number
}

export type ImportDocsResult =
    | { readonly ok: true; readonly created: number; readonly updated: number; readonly unchanged: number }
    | { readonly ok: false; readonly message: string }

export interface OptionsStore {
    readonly getDoc: (tenantId: number, key: string) => Promise<OptionDoc | null>
    readonly queryDocs: (
        tenantId: number,
        condition: Record<string, unknown>,
        options: QueryOptions,
    ) => Promise<OptionDoc[]>
    readonly insertDoc: (doc: OptionDoc, operator?: string | null) => Promise<boolean>
    readonly updateWhere: (
        tenantId: number,
        key: string,
        condition: Record<string, unknown>,
        patch: Record<string, unknown>,
        operator?: string | null,
    ) => Promise<number>
    readonly removeDoc: (tenantId: number, key: string, version?: number, operator?: string | null) => Promise<number>
    readonly historyList: (tenantId: number, key: string, limit: number, offset: number) => Promise<OptionHistoryListResult>
    readonly rollbackDoc: (tenantId: number, historyId: number, operator?: string | null) => Promise<OptionRollbackResult>
    readonly importDocs: (
        tenantId: number,
        items: readonly OptionImportItem[],
        operator?: string | null,
    ) => Promise<ImportDocsResult>
}

const OPTION_VALUE_TYPES: readonly OptionValueType[] = ['string', 'number', 'select', 'multi_select', 'text', 'secret']
const OPTION_HISTORY_ACTIONS: readonly OptionHistoryAction[] = ['create', 'update', 'toggle', 'delete', 'rollback']

function isOptionValueType(value: unknown): value is OptionValueType {
    return typeof value === 'string' && OPTION_VALUE_TYPES.some((item) => item === value)
}

function isOptionHistoryAction(value: unknown): value is OptionHistoryAction {
    return typeof value === 'string' && OPTION_HISTORY_ACTIONS.some((item) => item === value)
}

/** 文档主键：租户与键的复合编码，保持与条件过滤的键集合口径一致 */
export const docId = (tenantId: number, key: string): string => `${tenantId}::${key}`

let rpcCaller: RpcCaller | null = null

function callRpc(): RpcCaller {
    if (rpcCaller === null) rpcCaller = createTenantRpcCaller(getConfig())
    return rpcCaller
}

function readNumber(raw: Record<string, unknown>, key: string, fallback: number): number {
    const value = raw[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function toOptionDoc(raw: unknown, tenantId: number): OptionDoc | null {
    if (!isRecord(raw)) return null
    const key = raw['key']
    if (typeof key !== 'string' || key.length === 0) return null
    const value = typeof raw['value'] === 'string' ? raw['value'] : ''
    const type = isOptionValueType(raw['valueType']) ? raw['valueType'] : 'string'
    const group = typeof raw['group'] === 'string' ? raw['group'] : 'general'
    const desc = typeof raw['desc'] === 'string' ? raw['desc'] : null
    const defaultValue = typeof raw['defaultValue'] === 'string' ? raw['defaultValue'] : undefined
    const rawCandidates = raw['candidates']
    const candidates =
        Array.isArray(rawCandidates) && rawCandidates.every((item): item is string => typeof item === 'string')
            ? [...rawCandidates]
            : undefined
    const statusValue = raw['status']
    const status = statusValue === 0 || statusValue === 1 ? statusValue : 1
    return {
        key,
        value,
        type,
        group,
        desc,
        ...(defaultValue === undefined ? {} : { defaultValue }),
        ...(candidates === undefined ? {} : { candidates }),
        status,
        isEncrypted: raw['isEncrypted'] === true,
        isSystem: raw['isSystem'] === true,
        version: readNumber(raw, 'version', 1),
        tenantId,
        createdAt: readNumber(raw, 'createdAt', 0),
        updatedAt: readNumber(raw, 'updatedAt', 0),
    }
}

function readCode(raw: unknown): string {
    return isRecord(raw) && typeof raw['code'] === 'string' ? raw['code'] : 'WRITE_FAILED'
}

function readNullableNumber(raw: Record<string, unknown>, key: string): number | null {
    const value = raw[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function toHistoryItem(raw: unknown): OptionHistoryItem | null {
    if (!isRecord(raw)) return null
    const id = readNumber(raw, 'id', 0)
    const key = raw['key']
    const action = raw['action']
    if (id <= 0 || typeof key !== 'string' || key.length === 0 || !isOptionHistoryAction(action)) return null
    const operator = raw['operator']
    return {
        id,
        key,
        action,
        oldValue: typeof raw['oldValue'] === 'string' ? raw['oldValue'] : null,
        newValue: typeof raw['newValue'] === 'string' ? raw['newValue'] : null,
        oldVersion: readNullableNumber(raw, 'oldVersion'),
        newVersion: readNullableNumber(raw, 'newVersion'),
        operator: typeof operator === 'string' && operator.length > 0 ? operator : null,
        createdAt: readNumber(raw, 'createdAt', 0),
    }
}

function isOk(raw: unknown): raw is Record<string, unknown> {
    return isRecord(raw) && raw['ok'] === true
}

export function createStore(): OptionsStore {
    async function getDoc(tenantId: number, key: string): Promise<OptionDoc | null> {
        const result = await callRpc()('config_get', { p_tenant_id: tenantId, p_key: key })
        return toOptionDoc(result, tenantId)
    }

    async function queryDocs(
        tenantId: number,
        condition: Record<string, unknown>,
        options: QueryOptions,
    ): Promise<OptionDoc[]> {
        const result = await callRpc()('config_list', { p_tenant_id: tenantId, p_group: '', p_keyword: '' })
        const rawItems = isRecord(result) && Array.isArray(result['items']) ? result['items'] : []
        let docs = rawItems
            .map((item) => toOptionDoc(item, tenantId))
            .filter((doc): doc is OptionDoc => doc !== null)
        const status = condition['status']
        if (typeof status === 'number') {
            docs = docs.filter((doc) => doc.status === status)
        }
        const idCondition = condition['_id']
        if (isRecord(idCondition) && Array.isArray(idCondition['$in'])) {
            const allowed = new Set(idCondition['$in'].filter((item): item is string => typeof item === 'string'))
            docs = docs.filter((doc) => allowed.has(docId(tenantId, doc.key)))
        }
        const skip = options.skip ?? 0
        return docs.slice(skip, skip + options.limit)
    }

    async function insertDoc(doc: OptionDoc, operator: string | null = null): Promise<boolean> {
        const result = await callRpc()('config_create', {
            p_tenant_id: doc.tenantId,
            p_key: doc.key,
            p_payload: {
                value: doc.value,
                valueType: doc.type,
                group: doc.group,
                description: doc.desc ?? '',
                defaultValue: doc.defaultValue ?? '',
                candidates: doc.candidates ?? [],
                status: doc.status,
                encrypt: doc.isEncrypted,
                isSystem: doc.isSystem,
            },
            p_operator: operator,
        })
        if (isOk(result)) return true
        const code = readCode(result)
        if (code === 'DUPLICATE_KEY') return false
        throw new Error(code)
    }

    async function updateWhere(
        tenantId: number,
        key: string,
        condition: Record<string, unknown>,
        patch: Record<string, unknown>,
        operator: string | null = null,
    ): Promise<number> {
        const expectedVersion = typeof condition['version'] === 'number' ? condition['version'] : 0
        const hasValue = 'value' in patch && patch['value'] !== undefined
        const hasDesc = 'desc' in patch
        const hasGroup = 'group' in patch && patch['group'] !== undefined
        const hasStatus = 'status' in patch && patch['status'] !== undefined
        let result: unknown
        if (!hasValue && !hasDesc && !hasGroup && hasStatus) {
            result = await callRpc()('config_toggle', {
                p_tenant_id: tenantId,
                p_key: key,
                p_expected_version: expectedVersion,
                p_operator: operator,
            })
        } else {
            const payload: Record<string, unknown> = {}
            if (hasValue) payload['value'] = patch['value']
            if (hasDesc) payload['description'] = patch['desc'] ?? ''
            if (hasGroup) payload['group'] = patch['group']
            if (hasStatus) payload['status'] = patch['status']
            result = await callRpc()('config_update', {
                p_tenant_id: tenantId,
                p_key: key,
                p_expected_version: expectedVersion,
                p_payload: payload,
                p_operator: operator,
            })
        }
        if (isOk(result)) return 1
        const code = readCode(result)
        if (code === 'VERSION_CONFLICT' || code === 'NOT_FOUND') return 0
        if (code === 'SYSTEM_PROTECTED') throw new Error('SYSTEM_IMMUTABLE')
        throw new Error(code)
    }

    async function removeDoc(
        tenantId: number,
        key: string,
        version?: number,
        operator: string | null = null,
    ): Promise<number> {
        let expectedVersion = version
        if (expectedVersion === undefined) {
            const current = await getDoc(tenantId, key)
            if (current === null) return 0
            expectedVersion = current.version
        }
        const result = await callRpc()('config_delete', {
            p_tenant_id: tenantId,
            p_key: key,
            p_expected_version: expectedVersion,
            p_operator: operator,
        })
        if (isOk(result)) return 1
        const code = readCode(result)
        if (code === 'NOT_FOUND') return 0
        if (code === 'VERSION_CONFLICT') throw new Error('VERSION_CONFLICT')
        if (code === 'SYSTEM_PROTECTED') throw new Error('SYSTEM_IMMUTABLE')
        throw new Error(code)
    }

    async function historyList(
        tenantId: number,
        key: string,
        limit: number,
        offset: number,
    ): Promise<OptionHistoryListResult> {
        const result = await callRpc()('config_history_list', {
            p_tenant_id: tenantId,
            p_key: key,
            p_limit: limit,
            p_offset: offset,
        })
        const rawList = isRecord(result) && Array.isArray(result['list']) ? result['list'] : []
        const totalValue = isRecord(result) ? result['total'] : 0
        const total = typeof totalValue === 'number' && Number.isFinite(totalValue) ? totalValue : 0
        return {
            total,
            list: rawList.map(toHistoryItem).filter((item): item is OptionHistoryItem => item !== null),
        }
    }

    async function rollbackDoc(
        tenantId: number,
        historyId: number,
        operator: string | null = null,
    ): Promise<OptionRollbackResult> {
        const result = await callRpc()('config_rollback', {
            p_tenant_id: tenantId,
            p_history_id: historyId,
            p_operator: operator,
        })
        if (isOk(result)) {
            const doc = toOptionDoc(isRecord(result) ? result['item'] : undefined, tenantId)
            if (doc === null) throw new Error('RPC 写入返回结构异常')
            return { doc, changed: isRecord(result) && result['changed'] === true }
        }
        throw new Error(readCode(result))
    }

    async function importDocs(
        tenantId: number,
        items: readonly OptionImportItem[],
        operator: string | null = null,
    ): Promise<ImportDocsResult> {
        const result = await callRpc()('config_import', {
            p_tenant_id: tenantId,
            p_items: items,
            p_operator: operator,
        })
        if (isOk(result)) {
            return {
                ok: true,
                created: readNumber(result, 'created', 0),
                updated: readNumber(result, 'updated', 0),
                unchanged: readNumber(result, 'unchanged', 0),
            }
        }
        const message =
            isRecord(result) && typeof result['message'] === 'string' && result['message'].length > 0
                ? result['message']
                : '导入配置失败'
        return { ok: false, message }
    }

    return { getDoc, queryDocs, insertDoc, updateWhere, removeDoc, historyList, rollbackDoc, importDocs }
}

let sharedStore: OptionsStore | null = null

/** 取共享存储实例，避免各处新建导致 RPC 客户端重复初始化 */
export function getStore(): OptionsStore {
    if (sharedStore === null) sharedStore = createStore()
    return sharedStore
}

export function resetStoreForTest(): void {
    sharedStore = null
    rpcCaller = null
}

/** 公开白名单 RPC：读取当前租户已放行的匿名配置键 */
export async function listPublicOptionKeys(tenantId: number): Promise<string[]> {
    const result = await callRpc()('public_option_list', { p_tenant_id: tenantId })
    return Array.isArray(result) ? result.filter((item): item is string => typeof item === 'string') : []
}

/** 公开白名单 RPC：放行非加密且已启用的配置项 */
export async function grantPublicOption(tenantId: number, key: string): Promise<boolean> {
    const result = await callRpc()('public_option_grant', { p_tenant_id: tenantId, p_key: key })
    return isRecord(result) && result['ok'] === true
}

/** 公开白名单 RPC：撤销配置项的匿名读取权限 */
export async function revokePublicOption(tenantId: number, key: string): Promise<boolean> {
    const result = await callRpc()('public_option_revoke', { p_tenant_id: tenantId, p_key: key })
    return isRecord(result) && result['ok'] === true
}

/** 批量按 key 读取：经一次 config_list 过滤主键集合，避免逐个 RPC */
export async function batchGetDocs(
    store: OptionsStore,
    tenantId: number,
    keys: readonly string[],
): Promise<OptionDoc[]> {
    if (keys.length === 0) return []
    const ids = keys.map((key) => docId(tenantId, key))
    return store.queryDocs(
        tenantId,
        { _id: { $in: ids } },
        { limit: Math.min(keys.length, OPTION_LIMITS.batchKeysMax) },
    )
}
