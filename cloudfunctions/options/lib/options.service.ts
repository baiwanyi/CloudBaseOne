/**
 * 系统配置业务服务：批量读取、分组列表、CRUD、启停与加解密，统一走缓存与租户隔离。
 * 复用约定：存储经 store 门面，缓存用 runtime 的 createTtlCache，加解密走 secret.service，
 * 校验走 validation；DTO 转换在此完成，secret 值恒置空。
 * 关键约束：所有操作强制传 tenantId；写后 invalidate 对应缓存键；noCache 配置直读存储；
 * 更新以 version 作 CAS，冲突由上层映射 409。
 */
import { createTtlCache } from 'cloudfunctionone/runtime/middleware'
import { OPTION_LIMITS } from './constants'
import { PRESET_BY_KEY } from './presets'
import { decryptOption, encryptOption, maskSecret } from './secret.service'
import { batchGetDocs, type OptionsStore } from './store'
import type { OptionDoc, OptionDto, OptionGroupMap } from './types'

/** 单条配置缓存：值为 OptionDoc | null，null 表示「记录不存在」也缓存 */
const docCache = createTtlCache<OptionDoc | null>(OPTION_LIMITS.defaultCacheTtlMs, {
    maxEntries: OPTION_LIMITS.cacheMaxEntries,
})

const cacheKey = (tenantId: string, key: string): string => `${tenantId}::${key}`

function toDto(doc: OptionDoc, presetValueType: OptionDoc['type']): OptionDto {
    return {
        key: doc.key,
        value: doc.isEncrypted ? maskSecret() : doc.value,
        valueType: presetValueType,
        group: doc.group,
        desc: doc.desc,
        status: doc.status,
        isEncrypted: doc.isEncrypted,
        version: doc.version,
    }
}

/** 读取原始文档（含解密前的密文），带缓存 */
export async function getRawDoc(store: OptionsStore, tenantId: string, key: string, bypassCache = false): Promise<OptionDoc | null> {
    const preset = PRESET_BY_KEY.get(key)
    const shouldUseCache = !bypassCache && preset?.noCache !== true
    const ck = cacheKey(tenantId, key)
    if (shouldUseCache) {
        return docCache.getOrLoad(ck, () => store.getDoc(tenantId, key))
    }
    const doc = await store.getDoc(tenantId, key)
    docCache.set(ck, doc)
    return doc
}

/** 读取配置值：secret 解密返回明文，仅供服务端内部使用 */
export async function resolveValue(store: OptionsStore, tenantId: string, key: string): Promise<string | null> {
    const doc = await getRawDoc(store, tenantId, key)
    if (doc === null) return null
    return doc.isEncrypted ? decryptOption(doc.value) : doc.value
}

/** 管理端读取单个配置值：加密项仅返回固定掩码，明文仅在服务端内部使用 */
export async function readAdminOptionValue(store: OptionsStore, tenantId: string, key: string): Promise<string | null> {
    const preset = PRESET_BY_KEY.get(key)
    if (preset === undefined) return null
    if (preset.encrypt) {
        const doc = await getRawDoc(store, tenantId, key)
        return doc === null ? null : maskSecret()
    }
    return resolveValue(store, tenantId, key)
}

/** 批量读取公开值：仅白名单键、仅非加密，返回 key→value */export async function batchPublicValues(store: OptionsStore, tenantId: string, keys: readonly string[]): Promise<Record<string, string | null>> {
    const result: Record<string, string | null> = {}
    const allowed = keys.filter((key) => {
        const preset = PRESET_BY_KEY.get(key)
        return preset !== undefined && preset.scope === 'public' && !preset.encrypt
    })
    if (allowed.length === 0) return result
    const docs = await batchGetDocs(store, tenantId, allowed)
    const byKey = new Map(docs.map((doc) => [doc.key, doc]))
    for (const key of allowed) {
        const doc = byKey.get(key)
        result[key] = doc === undefined ? null : doc.value
    }
    return result
}

/** 分组列表：全量启用项按 group 聚合，secret 值脱敏 */
export async function listGrouped(store: OptionsStore, tenantId: string): Promise<OptionGroupMap> {
    const docs = await store.queryDocs(tenantId, { status: 1 }, { limit: 1000 })
    const grouped: OptionGroupMap = {}
    for (const doc of docs) {
        const valueType = PRESET_BY_KEY.get(doc.key)?.valueType ?? doc.type
        const group = grouped[doc.group] ?? (grouped[doc.group] = [])
        group.push(toDto(doc, valueType))
    }
    return grouped
}

/** 新增配置：已存在拒绝，secret 加密落库 */
export async function createOption(store: OptionsStore, tenantId: string, doc: OptionDoc, plaintext: string): Promise<OptionDto> {
    const existing = await store.getDoc(tenantId, doc.key)
    if (existing !== null) throw new Error('KEY_DUPLICATE')
    const stored: OptionDoc = {
        ...doc,
        value: doc.isEncrypted ? encryptOption(plaintext) : plaintext,
        tenantId,
        version: 1,
    }
    const didAdd = await store.insertDoc(stored)
    if (!didAdd) throw new Error('KEY_DUPLICATE')
    docCache.invalidate(cacheKey(tenantId, doc.key))
    return toDto(stored, doc.type)
}

/** 编辑配置：带 version CAS；secret 留空时保持原密文不变 */
export async function updateOption(
    store: OptionsStore,
    tenantId: string,
    key: string,
    value: string,
    version: number,
    patchMeta: { readonly desc?: string; readonly group?: string },
): Promise<OptionDto> {
    const current = await store.getDoc(tenantId, key)
    if (current === null) throw new Error('NOT_FOUND')
    const preset = PRESET_BY_KEY.get(key)
    const isEncrypted = current.isEncrypted || preset?.encrypt === true
    const newValue = isEncrypted
        ? (value.length === 0 ? current.value : encryptOption(value))
        : value
    const updated = await store.updateWhere(tenantId, key, { version }, {
        value: newValue,
        isEncrypted,
        ...patchMeta,
        updatedAt: Date.now(),
    })
    if (updated === 0) throw new Error('VERSION_CONFLICT')
    docCache.invalidate(cacheKey(tenantId, key))
    const nextDoc: OptionDoc = {
        ...current,
        ...patchMeta,
        value: newValue,
        isEncrypted,
        version: version + 1,
    }
    return toDto(nextDoc, preset?.valueType ?? current.type)
}

/** 删除配置：系统内置项禁删 */
export async function removeOption(store: OptionsStore, tenantId: string, key: string): Promise<void> {
    const doc = await store.getDoc(tenantId, key)
    if (doc === null) throw new Error('NOT_FOUND')
    if (doc.isSystem) throw new Error('SYSTEM_IMMUTABLE')
    const removed = await store.removeDoc(tenantId, key)
    if (removed === 0) throw new Error('NOT_FOUND')
    docCache.invalidate(cacheKey(tenantId, key))
}

/** 启停切换：带 version CAS */
export async function toggleOptionStatus(
    store: OptionsStore,
    tenantId: string,
    key: string,
    version: number,
): Promise<OptionDto> {
    const current = await store.getDoc(tenantId, key)
    if (current === null) throw new Error('NOT_FOUND')
    const nextStatus = current.status === 1 ? 0 : 1
    const updated = await store.updateWhere(tenantId, key, { version }, { status: nextStatus, updatedAt: Date.now() })
    if (updated === 0) throw new Error('VERSION_CONFLICT')
    docCache.invalidate(cacheKey(tenantId, key))
    const preset = PRESET_BY_KEY.get(key)
    return toDto({ ...current, status: nextStatus, version: version + 1 }, preset?.valueType ?? current.type)
}

/** 仅供测试清空缓存 */
export function resetCacheForTest(): void {
    docCache.clear()
}
