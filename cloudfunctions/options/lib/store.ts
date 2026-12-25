/**
 * 系统配置存储适配：options 集合的唯一数据库访问面，强制租户隔离与版本 CAS。
 * 复用约定：数据库实例来自 sdk 的 CloudBaseApp 与 DatabaseService，沿用 wechat store 的
 * withCollection 自动建表与 $set 更新约定；缓存用 runtime 的 createTtlCache。
 * 关键约束：所有查询强制注入 tenantId；更新以 version 作 CAS；文档不存在返回 null，连接失败上抛。
 */
import { CloudBaseApp, DatabaseService } from 'cloudsdkone'
import { getConfig } from './config'
import { OPTION_COLLECTIONS, OPTION_LIMITS } from './constants'
import type { OptionDoc } from './types'

export interface QueryOptions {
    readonly orderByField?: string
    readonly orderDirection?: 'asc' | 'desc'
    readonly skip?: number
    readonly limit: number
}

export interface OptionsStore {
    readonly getDoc: (tenantId: string, key: string) => Promise<OptionDoc | null>
    readonly queryDocs: (
        tenantId: string,
        condition: Record<string, unknown>,
        options: QueryOptions,
    ) => Promise<OptionDoc[]>
    readonly insertDoc: (doc: OptionDoc) => Promise<boolean>
    readonly updateWhere: (
        tenantId: string,
        key: string,
        condition: Record<string, unknown>,
        patch: Record<string, unknown>,
    ) => Promise<number>
    readonly removeDoc: (tenantId: string, key: string) => Promise<number>
    readonly insertAudit: (id: string, data: Record<string, unknown>) => Promise<boolean>
    readonly ensureCollections: () => Promise<void>
}

function readErrorCode(error: unknown): string {
    if (typeof error !== 'object' || error === null || !('code' in error)) return ''
    return typeof error.code === 'string' ? error.code.toUpperCase() : ''
}

function isTableExistsError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : ''
    return /table\s+exist|already\s+exist|已存在/iu.test(message) || readErrorCode(error).includes('ALREADY_EXIST')
}

function isCollectionMissingError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : ''
    const code = readErrorCode(error)
    return (
        /db or table not exist|collection.*not exist|table not exist/iu.test(message) ||
        code.includes('COLLECTION_NOT_EXIST') ||
        code.includes('TABLE_NOT_EXIST')
    )
}

function isDuplicateKeyError(error: unknown): boolean {
    const message = error instanceof Error ? `${error.name} ${error.message}`.toUpperCase() : ''
    const code = readErrorCode(error)
    return (
        message.includes('DUPLICATE') ||
        message.includes('ALREADY') ||
        message.includes('PRIMARY KEY') ||
        code.includes('DUPLICATE') ||
        code.includes('ALREADY') ||
        code.includes('PRIMARY_KEY')
    )
}

function isNotFoundError(error: unknown): boolean {
    const message = error instanceof Error ? `${error.name} ${error.message}`.toUpperCase() : ''
    const code = readErrorCode(error)
    return (
        message.includes('NOT FOUND') ||
        message.includes('NOT_FOUND') ||
        message.includes('DOCUMENT_NOT_EXIST') ||
        code.includes('NOT_FOUND') ||
        code.includes('DOCUMENT_NOT_EXIST')
    )
}

/** 文档主键：租户与键的复合编码，保证 (tenantId, key) 唯一 */
export const docId = (tenantId: string, key: string): string => `${tenantId}::${key}`

let databaseService: DatabaseService | null = null

function getService(): DatabaseService {
    if (databaseService !== null) return databaseService
    const config = getConfig()
    const app = CloudBaseApp.getInstance({
        env: config.envId,
        ...(config.region === null ? {} : { region: config.region }),
        ...(config.apiKey === null ? {} : { accessKey: config.apiKey }),
    })
    databaseService = new DatabaseService(app)
    return databaseService
}

export function resetDatabaseHandle(): void {
    databaseService = null
}

export function createStore(): OptionsStore {
    const service = (): DatabaseService => getService()

    async function ensureCollection(name: string): Promise<void> {
        try {
            await service().createCollection(name)
        } catch (error) {
            if (!isTableExistsError(error)) throw error
        }
    }

    async function withCollection<T>(name: string, run: () => Promise<T>): Promise<T> {
        try {
            return await run()
        } catch (error) {
            if (!isCollectionMissingError(error)) throw error
            await ensureCollection(name)
            return run()
        }
    }

    function readString(raw: Record<string, unknown>, key: string): string {
        const value = raw[key]
        return typeof value === 'string' ? value : ''
    }

    function readNumber(raw: Record<string, unknown>, key: string, fallback: number): number {
        const value = raw[key]
        return typeof value === 'number' && Number.isFinite(value) ? value : fallback
    }

    function toDoc(raw: Record<string, unknown>): OptionDoc {
        return {
            key: readString(raw, 'key'),
            value: readString(raw, 'value'),
            type: (raw['type'] as OptionDoc['type']) ?? 'string',
            group: readString(raw, 'group'),
            desc: typeof raw['desc'] === 'string' ? raw['desc'] : null,
            ...(typeof raw['defaultValue'] === 'string' ? { defaultValue: raw['defaultValue'] } : {}),
            ...(Array.isArray(raw['candidates']) && raw['candidates'].every((item) => typeof item === 'string')
                ? { candidates: raw['candidates'] as string[] }
                : {}),
            status: readNumber(raw, 'status', 1),
            isEncrypted: raw['isEncrypted'] === true,
            isSystem: raw['isSystem'] === true,
            version: readNumber(raw, 'version', 1),
            tenantId: readString(raw, 'tenantId'),
            createdAt: readNumber(raw, 'createdAt', 0),
            updatedAt: readNumber(raw, 'updatedAt', 0),
        }
    }

    async function getDoc(tenantId: string, key: string): Promise<OptionDoc | null> {
        try {
            const result = await withCollection(OPTION_COLLECTIONS.options, () =>
                service().collection(OPTION_COLLECTIONS.options).doc(docId(tenantId, key)).get(),
            )
            const raw = result.data[0]
            return raw === undefined ? null : toDoc(raw)
        } catch (error) {
            if (isNotFoundError(error)) return null
            throw error
        }
    }

    async function queryDocs(
        tenantId: string,
        condition: Record<string, unknown>,
        options: QueryOptions,
    ): Promise<OptionDoc[]> {
        const filter = { tenantId, ...condition }
        const page = await withCollection(OPTION_COLLECTIONS.options, async () => {
            let query = service().collection(OPTION_COLLECTIONS.options).where(filter)
            if (options.orderByField !== undefined) {
                query = query.orderBy(options.orderByField, options.orderDirection ?? 'desc')
            }
            if (options.skip !== undefined) query = query.skip(options.skip)
            return query.limit(options.limit).get()
        })
        return page.data.map(toDoc)
    }

    async function insertDoc(doc: OptionDoc): Promise<boolean> {
        try {
            await withCollection(OPTION_COLLECTIONS.options, () =>
                service()
                    .collection(OPTION_COLLECTIONS.options)
                    .add({ ...doc, _id: docId(doc.tenantId, doc.key) }),
            )
            return true
        } catch (error) {
            if (isDuplicateKeyError(error)) return false
            throw error
        }
    }

    async function updateWhere(
        tenantId: string,
        key: string,
        condition: Record<string, unknown>,
        patch: Record<string, unknown>,
    ): Promise<number> {
        const filter = { tenantId, _id: docId(tenantId, key), ...condition }
        const result = await withCollection(OPTION_COLLECTIONS.options, () =>
            service().collection(OPTION_COLLECTIONS.options).where(filter).update({ $set: patch }),
        )
        return result.updated
    }

    async function removeDoc(tenantId: string, key: string): Promise<number> {
        const result = await withCollection(OPTION_COLLECTIONS.options, () =>
            service().collection(OPTION_COLLECTIONS.options).doc(docId(tenantId, key)).remove(),
        )
        return result.deleted
    }

    async function insertAudit(id: string, data: Record<string, unknown>): Promise<boolean> {
        try {
            await withCollection(OPTION_COLLECTIONS.auditLogs, () =>
                service()
                    .collection(OPTION_COLLECTIONS.auditLogs)
                    .add({ ...data, _id: id }),
            )
            return true
        } catch (error) {
            if (isDuplicateKeyError(error)) return false
            throw error
        }
    }

    async function ensureCollections(): Promise<void> {
        await ensureCollection(OPTION_COLLECTIONS.options)
        await ensureCollection(OPTION_COLLECTIONS.auditLogs)
    }

    return { getDoc, queryDocs, insertDoc, updateWhere, removeDoc, insertAudit, ensureCollections }
}

let sharedStore: OptionsStore | null = null

/** 取共享存储实例，避免各处新建导致句柄与缓存各自失效 */
export function getStore(): OptionsStore {
    if (sharedStore === null) sharedStore = createStore()
    return sharedStore
}

export function resetStoreForTest(): void {
    sharedStore = null
}

/** 批量按 key 读取：用 $in 一次查询替代逐个读取 */
export async function batchGetDocs(
    store: OptionsStore,
    tenantId: string,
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
