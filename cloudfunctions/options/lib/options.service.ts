/**
 * 系统配置业务服务：批量读取、分组列表、CRUD、启停与加解密，统一走缓存与租户隔离。
 * 复用约定：存储经 store 门面，缓存用 runtime 的 createTtlCache，加解密走 secret.service，
 * 校验走 validation；DTO 转换在此完成，secret 值恒置空。
 * 关键约束：所有操作强制传 tenantId；写后 invalidate 对应缓存键；noCache 配置直读存储；
 * 更新以 version 作 CAS，冲突由上层映射 409。
 */
import { createTtlCache } from 'cloudfunctionone/runtime/middleware'
import { OPTION_LIMITS, PUBLIC_OPTION_KEYS } from './constants'
import { OptionsRequestError } from './response'
import { decryptOption, encryptOption, maskSecret } from './secret.service'
import { batchGetDocs, type OptionsStore } from './store'
import { validateOptionValue } from './validation'
import type {
    OptionDoc,
    OptionDto,
    OptionExportItem,
    OptionGroupMap,
    OptionHistoryListResult,
    OptionImportInput,
    OptionImportItem,
    OptionImportResult,
    OptionValueType,
} from './types'

/** 单条配置缓存：值为 OptionDoc | null，null 表示「记录不存在」也缓存 */
const docCache = createTtlCache<OptionDoc | null>(OPTION_LIMITS.defaultCacheTtlMs, {
    maxEntries: OPTION_LIMITS.cacheMaxEntries,
})

const cacheKey = (tenantId: number, key: string): string => `${tenantId}::${key}`

function toDto(doc: OptionDoc, presetValueType: OptionDoc['type']): OptionDto {
    return {
        key: doc.key,
        value: doc.isEncrypted ? maskSecret() : doc.value,
        valueType: presetValueType,
        group: doc.group,
        desc: doc.desc,
        ...(doc.defaultValue === undefined ? {} : { defaultValue: doc.defaultValue }),
        ...(doc.candidates === undefined ? {} : { candidates: doc.candidates }),
        status: doc.status,
        isEncrypted: doc.isEncrypted,
        version: doc.version,
    }
}

/** 读取原始文档（含解密前的密文），带缓存 */
export async function getRawDoc(
    store: OptionsStore,
    tenantId: number,
    key: string,
    bypassCache = false,
): Promise<OptionDoc | null> {
    const ck = cacheKey(tenantId, key)
    if (!bypassCache) {
        return docCache.getOrLoad(ck, () => store.getDoc(tenantId, key))
    }
    const doc = await store.getDoc(tenantId, key)
    docCache.set(ck, doc)
    return doc
}

/** 读取配置值：secret 解密返回明文，仅供服务端内部使用 */
export async function resolveValue(store: OptionsStore, tenantId: number, key: string): Promise<string | null> {
    const doc = await getRawDoc(store, tenantId, key)
    if (doc === null) return null
    return doc.isEncrypted ? decryptOption(doc.value) : doc.value
}

/** 管理端读取单个配置值：加密项仅返回固定掩码，明文仅在服务端内部使用 */
export async function readAdminOptionValue(store: OptionsStore, tenantId: number, key: string): Promise<string | null> {
    const doc = await getRawDoc(store, tenantId, key)
    if (doc === null) return null
    return doc.isEncrypted ? maskSecret() : doc.value
}

/** 批量读取公开值：仅白名单键、仅非加密，返回 key→value */
export async function batchPublicValues(
    store: OptionsStore,
    tenantId: number,
    keys: readonly string[],
): Promise<Record<string, string | null>> {
    const result: Record<string, string | null> = {}
    const allowed = keys.filter((key) => PUBLIC_OPTION_KEYS.includes(key))
    if (allowed.length === 0) return result
    const docs = await batchGetDocs(store, tenantId, allowed)
    const byKey = new Map(docs.map((doc) => [doc.key, doc]))
    for (const key of allowed) {
        const doc = byKey.get(key)
        result[key] = doc === undefined || doc.isEncrypted ? null : doc.value
    }
    return result
}

/** 分组列表：全量启用项按 group 聚合，secret 值脱敏 */
export async function listGrouped(store: OptionsStore, tenantId: number): Promise<OptionGroupMap> {
    const docs = await store.queryDocs(tenantId, { status: 1 }, { limit: 1000 })
    const grouped: OptionGroupMap = {}
    for (const doc of docs) {
        const group = grouped[doc.group] ?? (grouped[doc.group] = [])
        group.push(toDto(doc, doc.type))
    }
    return grouped
}

/** 新增配置：已存在拒绝，secret 加密落库 */
export async function createOption(
    store: OptionsStore,
    tenantId: number,
    doc: OptionDoc,
    plaintext: string,
    operator: string | null = null,
): Promise<OptionDto> {
    const existing = await store.getDoc(tenantId, doc.key)
    if (existing !== null) throw new Error('KEY_DUPLICATE')
    const stored: OptionDoc = {
        ...doc,
        value: doc.isEncrypted ? encryptOption(plaintext) : plaintext,
        tenantId,
        version: 1,
    }
    const didAdd = await store.insertDoc(stored, operator)
    if (!didAdd) throw new Error('KEY_DUPLICATE')
    docCache.invalidate(cacheKey(tenantId, doc.key))
    return toDto(stored, doc.type)
}

/** 编辑配置：带 version CAS；secret 留空时保持原密文不变 */
export async function updateOption(
    store: OptionsStore,
    tenantId: number,
    key: string,
    value: string,
    version: number,
    patchMeta: { readonly desc?: string; readonly group?: string },
    operator: string | null = null,
): Promise<OptionDto> {
    const current = await store.getDoc(tenantId, key)
    if (current === null) throw new Error('NOT_FOUND')
    if (value.length > 0) {
        const valueError = validateOptionValue(value, current.type, current.candidates)
        if (valueError !== null) throw new Error(valueError.includes('大小') ? 'VALUE_TOO_LARGE' : 'VALUE_EMPTY')
    }
    const newValue = current.isEncrypted ? (value.length === 0 ? current.value : encryptOption(value)) : value
    const updated = await store.updateWhere(
        tenantId,
        key,
        { version },
        {
            value: newValue,
            ...patchMeta,
            updatedAt: Date.now(),
        },
        operator,
    )
    if (updated === 0) throw new Error('VERSION_CONFLICT')
    docCache.invalidate(cacheKey(tenantId, key))
    const nextDoc: OptionDoc = {
        ...current,
        ...patchMeta,
        value: newValue,
        version: version + 1,
    }
    return toDto(nextDoc, current.type)
}

/** 删除配置：系统内置项禁删 */
export async function removeOption(
    store: OptionsStore,
    tenantId: number,
    key: string,
    operator: string | null = null,
): Promise<void> {
    const doc = await store.getDoc(tenantId, key)
    if (doc === null) throw new Error('NOT_FOUND')
    if (doc.isSystem) throw new Error('SYSTEM_IMMUTABLE')
    const removed = await store.removeDoc(tenantId, key, doc.version, operator)
    if (removed === 0) throw new Error('NOT_FOUND')
    docCache.invalidate(cacheKey(tenantId, key))
}

/** 启停切换：带 version CAS */
export async function toggleOptionStatus(
    store: OptionsStore,
    tenantId: number,
    key: string,
    version: number,
    operator: string | null = null,
): Promise<OptionDto> {
    const current = await store.getDoc(tenantId, key)
    if (current === null) throw new Error('NOT_FOUND')
    const nextStatus = current.status === 1 ? 0 : 1
    const updated = await store.updateWhere(
        tenantId,
        key,
        { version },
        { status: nextStatus, updatedAt: Date.now() },
        operator,
    )
    if (updated === 0) throw new Error('VERSION_CONFLICT')
    docCache.invalidate(cacheKey(tenantId, key))
    return toDto({ ...current, status: nextStatus, version: version + 1 }, current.type)
}

/** 配置历史：值按当前配置是否加密或已删除统一脱敏，避免回显密文与已删除配置的原文 */
export async function listHistory(
    store: OptionsStore,
    tenantId: number,
    key: string,
    limit: number,
    offset: number,
): Promise<OptionHistoryListResult> {
    const result = await store.historyList(tenantId, key, limit, offset)
    const keys = [...new Set(result.list.map((item) => item.key))]
    const maskedByKey = new Map<string, boolean>()
    for (const itemKey of keys) {
        const doc = await getRawDoc(store, tenantId, itemKey)
        maskedByKey.set(itemKey, doc === null || doc.isEncrypted)
    }
    const mask = (value: string | null, isMasked: boolean): string | null => {
        if (value === null) return null
        return isMasked ? maskSecret() : value
    }
    return {
        total: result.total,
        list: result.list.map((item) => {
            const isMasked = maskedByKey.get(item.key) ?? true
            return {
                ...item,
                oldValue: mask(item.oldValue, isMasked),
                newValue: mask(item.newValue, isMasked),
            }
        }),
    }
}

/** 回滚配置到历史记录旧值：失效缓存并返回最新 DTO 与是否实际变更 */
export async function rollbackOption(
    store: OptionsStore,
    tenantId: number,
    historyId: number,
    operator: string | null = null,
): Promise<{ readonly option: OptionDto; readonly changed: boolean }> {
    const result = await store.rollbackDoc(tenantId, historyId, operator)
    docCache.invalidate(cacheKey(tenantId, result.doc.key))
    return { option: toDto(result.doc, result.doc.type), changed: result.changed }
}

/** 导出配置：含停用项与元数据，加密配置值置空避免回显密文 */
export async function exportOptions(
    store: OptionsStore,
    tenantId: number,
): Promise<{ readonly items: OptionExportItem[] }> {
    const docs = await store.queryDocs(tenantId, {}, { limit: 1000 })
    return {
        items: docs.map((doc) => ({
            key: doc.key,
            value: doc.isEncrypted ? '' : doc.value,
            valueType: doc.type,
            group: doc.group,
            desc: doc.desc,
            ...(doc.defaultValue === undefined ? {} : { defaultValue: doc.defaultValue }),
            ...(doc.candidates === undefined ? {} : { candidates: doc.candidates }),
            status: doc.status,
            encrypt: doc.isEncrypted,
            version: doc.version,
        })),
    }
}

/** 批量导入配置：先全量校验与加密，再交存储单事务写入并失效相关缓存 */
export async function importOptions(
    store: OptionsStore,
    tenantId: number,
    items: readonly OptionImportInput[],
    operator: string | null = null,
): Promise<OptionImportResult> {
    const currentDocs = await batchGetDocs(
        store,
        tenantId,
        items.map((item) => item.key),
    )
    const currentByKey = new Map(currentDocs.map((doc) => [doc.key, doc]))
    const prepared: OptionImportItem[] = items.map((item, index) => {
        const valueType: OptionValueType = item.valueType ?? 'string'
        const current = currentByKey.get(item.key)
        const candidatesInput = item.candidates
        const candidates = candidatesInput ?? []
        const plainValue = item.value
        const shouldEncrypt = item.encrypt ?? (valueType === 'secret' || current?.isEncrypted === true)
        const valueError = plainValue.length > 0 ? validateOptionValue(plainValue, valueType, candidatesInput) : null
        if (valueError !== null) {
            throw new OptionsRequestError(400, 'IMPORT_INVALID', `第 ${index + 1} 条：${valueError}`)
        }
        const isEncrypted = plainValue.length > 0 ? shouldEncrypt : current?.isEncrypted === true || valueType === 'secret'
        if (plainValue.length === 0 && isEncrypted && current?.isEncrypted !== true) {
            throw new OptionsRequestError(400, 'IMPORT_INVALID', `第 ${index + 1} 条：配置值不能为空`)
        }
        return {
            key: item.key,
            value: plainValue.length > 0 && isEncrypted ? encryptOption(plainValue) : plainValue,
            valueType,
            group: item.group ?? 'general',
            desc: item.desc ?? null,
            defaultValue: item.defaultValue ?? null,
            candidates,
            status: item.status ?? 1,
            encrypt: isEncrypted,
        }
    })
    const result = await store.importDocs(tenantId, prepared, operator)
    if (!result.ok) throw new OptionsRequestError(400, 'IMPORT_INVALID', result.message)
    for (const item of prepared) docCache.invalidate(cacheKey(tenantId, item.key))
    return { created: result.created, updated: result.updated, unchanged: result.unchanged }
}

/** 仅供测试清空缓存 */
export function resetCacheForTest(): void {
    docCache.clear()
}
