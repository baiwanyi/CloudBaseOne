/**
 * CloudBase 用量查询服务：复用 cloudfunctionone/admin-api 的用量聚合、缓存与熔断策略，并补充云存储容量。
 * 复用约定：套餐与资源点由 createUsageService 提供，云存储容量经 callTcbApi 查询 DescribeQuotaData；
 * 缓存与熔断状态经文档库适配器落地，配置只从 lib/config.ts 读取，响应 DTO 与 @packages/contracts 一致。
 * 关键约束：熔断作用域 ID 由框架规范化，缓存仅保存 15 分钟真实数据；存储读写异常须上抛，
 * 不得静默当作熔断打开或降级快照；上游容量查询失败单独降级并记录可观测日志，不影响套餐用量。
 */
import { callTcbApi, createUsageCircuitBreaker, createUsageService } from 'cloudfunctionone/admin-api'
import { isRecord } from 'cloudsdkone'
import type { CloudbaseInfoData, CloudbaseStorageUsage } from '@packages/contracts'
import { createLazyApp } from '@packages/fn'
import { getConfig } from './config'
import type { SystemFunctionConfig } from './config'
import type { UsageKvStore } from 'cloudfunctionone/admin-api'
import type { CircuitBreaker } from 'cloudfunctionone/runtime/middleware'
import type { CircuitStore } from 'cloudsdkone/contracts'

const DASHBOARD_COLLECTIONS = {
    usageCache: 'cb_cloudbase_usage_cache',
    circuits: 'cb_cloudbase_circuits',
} as const

const CACHE_DOC_ID = 'current'
const STORAGE_CACHE_DOC_ID = 'storage'
const STORAGE_METRIC = 'StorageSizepkg'
const STORAGE_CACHE_TTL_MS = 15 * 60 * 1000
const STORAGE_FORCE_MIN_INTERVAL_MS = 60 * 1000

const lazy = createLazyApp(getConfig)
let breaker: CircuitBreaker | null = null

function isCollectionMissingError(error: unknown): boolean {
    const code = isRecord(error) ? Reflect.get(error, 'code') : undefined
    const data = isRecord(error) ? Reflect.get(error, 'data') : undefined
    const dataCode = isRecord(data) ? Reflect.get(data, 'code') : undefined
    const codeText = [code, dataCode]
        .filter((item): item is string => typeof item === 'string')
        .join(' ')
        .toUpperCase()
    const message = error instanceof Error ? error.message : ''
    return (
        codeText.includes('COLLECTION_NOT_EXIST') ||
        codeText.includes('TABLE_NOT_EXIST') ||
        /db or table not exist|collection.*not exist|table not exist/iu.test(message)
    )
}

function isTableExistsError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : ''
    return /table\s+exist|already\s+exist|已存在/iu.test(message)
}

function isDuplicateKeyError(error: unknown): boolean {
    const code = isRecord(error) ? Reflect.get(error, 'code') : undefined
    const data = isRecord(error) ? Reflect.get(error, 'data') : undefined
    const dataCode = isRecord(data) ? Reflect.get(data, 'code') : undefined
    const codeText = [code, dataCode]
        .filter((item): item is string => typeof item === 'string')
        .join(' ')
        .toUpperCase()
    const message = error instanceof Error ? `${error.name} ${error.message}`.toUpperCase() : ''
    return (
        codeText.includes('DUPLICATE') ||
        codeText.includes('ALREADY_EXIST') ||
        message.includes('DUPLICATE') ||
        message.includes('PRIMARY KEY')
    )
}

function isNotFoundError(error: unknown): boolean {
    const code = isRecord(error) ? Reflect.get(error, 'code') : undefined
    const data = isRecord(error) ? Reflect.get(error, 'data') : undefined
    const dataCode = isRecord(data) ? Reflect.get(data, 'code') : undefined
    const codeText = [code, dataCode]
        .filter((item): item is string => typeof item === 'string')
        .join(' ')
        .toUpperCase()
    const message = error instanceof Error ? `${error.name} ${error.message}`.toUpperCase() : ''
    return (
        codeText.includes('NOT_FOUND') ||
        codeText.includes('DOCUMENT_NOT_EXIST') ||
        message.includes('NOT_FOUND') ||
        message.includes('DOCUMENT_NOT_EXIST')
    )
}

async function withCollection<T>(name: string, run: () => Promise<T>): Promise<T> {
    try {
        return await run()
    } catch (error) {
        if (!isCollectionMissingError(error)) throw error
        try {
            await lazy.getDatabase().createCollection(name)
        } catch (createError) {
            if (!isTableExistsError(createError)) throw createError
        }
        return run()
    }
}

async function getDoc(collection: string, id: string): Promise<Record<string, unknown> | null> {
    try {
        const result = await withCollection(collection, () => lazy.getDatabase().collection(collection).doc(id).get())
        return result.data[0] ?? null
    } catch (error) {
        if (isNotFoundError(error)) return null
        throw error
    }
}

async function setDoc(collection: string, id: string, value: Record<string, unknown>): Promise<void> {
    await withCollection(collection, () => lazy.getDatabase().collection(collection).doc(id).set(value))
}

async function insertDoc(collection: string, id: string, value: Record<string, unknown>): Promise<boolean> {
    try {
        await withCollection(collection, () =>
            lazy
                .getDatabase()
                .collection(collection)
                .add({ ...value, _id: id }),
        )
        return true
    } catch (error) {
        if (isDuplicateKeyError(error)) return false
        throw error
    }
}

async function updateWhere(
    collection: string,
    condition: Record<string, unknown>,
    patch: Record<string, unknown>,
): Promise<number> {
    const result = await withCollection(collection, () =>
        lazy.getDatabase().collection(collection).where(condition).update({ $set: patch }),
    )
    return result.updated
}

async function removeDoc(collection: string, id: string): Promise<number> {
    const result = await withCollection(collection, () => lazy.getDatabase().collection(collection).doc(id).remove())
    return result.deleted
}

/** 用量缓存适配：固定文档 id，读写原语委托文档库 */
export function createUsageCacheStore(): UsageKvStore {
    return {
        read: async (): Promise<Record<string, unknown> | null> =>
            getDoc(DASHBOARD_COLLECTIONS.usageCache, CACHE_DOC_ID),
        write: async (value: Record<string, unknown>): Promise<void> => {
            await setDoc(DASHBOARD_COLLECTIONS.usageCache, CACHE_DOC_ID, value)
        },
    }
}

/** 熔断状态适配：updateWhere 返回受影响行数，可直接作为半开探测 CAS 结果 */
export function createCircuitStore(): CircuitStore {
    const collection = DASHBOARD_COLLECTIONS.circuits
    return {
        get: (id): Promise<Record<string, unknown> | null> => getDoc(collection, id),
        set: (id, value): Promise<void> => setDoc(collection, id, value),
        insert: (id, value): Promise<boolean> => insertDoc(collection, id, value),
        updateWhere: (id, condition, value): Promise<number> =>
            updateWhere(collection, { _id: id, ...condition }, value),
        remove: (id): Promise<number> => removeDoc(collection, id),
    }
}

function getBreaker(): CircuitBreaker {
    if (breaker === null) breaker = createUsageCircuitBreaker(createCircuitStore())
    return breaker
}

/** 仅供测试重置熔断器单例 */
export function resetCircuitBreakerForTest(): void {
    breaker = null
}

/** 查询云存储容量：DescribeQuotaData 的 StorageSizepkg 计量项（单位 MB），缓存 15 分钟 */
async function queryStorageUsage(
    options: { readonly force?: boolean } | undefined,
    config: SystemFunctionConfig,
    periodStart: string,
    periodEnd: string,
): Promise<CloudbaseStorageUsage> {
    const maxAge = options?.force === true ? STORAGE_FORCE_MIN_INTERVAL_MS : STORAGE_CACHE_TTL_MS
    try {
        const cached = await getDoc(DASHBOARD_COLLECTIONS.usageCache, STORAGE_CACHE_DOC_ID)
        const createdAt = cached?.['createdAt']
        const usedMB = cached?.['usedMB']
        if (
            cached?.['isLive'] === true &&
            typeof createdAt === 'number' &&
            Number.isFinite(createdAt) &&
            Date.now() - createdAt <= maxAge &&
            typeof usedMB === 'number' &&
            Number.isFinite(usedMB)
        ) {
            return { usedMB, isLive: true }
        }
    } catch {
        // 缓存读取失败视为未命中
    }
    if (config.secretId === null || config.secretKey === null) {
        return { usedMB: null, isLive: false }
    }
    try {
        const quota = await callTcbApi<{ Value?: number }>({ ...config, secretToken: null }, 'DescribeQuotaData', {
            MetricName: STORAGE_METRIC,
            StartTime: `${periodStart} 00:00:00`,
            EndTime: `${periodEnd} 23:59:59`,
        })
        const value = quota['Value']
        if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
            throw new Error('DescribeQuotaData 缺少有效的存储容量')
        }
        try {
            await setDoc(DASHBOARD_COLLECTIONS.usageCache, STORAGE_CACHE_DOC_ID, {
                usedMB: value,
                isLive: true,
                createdAt: Date.now(),
            })
        } catch {
            // 缓存写入失败不影响本次返回
        }
        return { usedMB: value, isLive: true }
    } catch (error) {
        console.error('[dashboard] 查询云存储容量失败', error instanceof Error ? error.message : error)
        return { usedMB: null, isLive: false }
    }
}

/** 查询云开发信息：普通调用走 15 分钟缓存，force=1 至少间隔 60 秒打上游 */
export async function getCloudbaseInfo(
    options?: { readonly force?: boolean },
    config: SystemFunctionConfig = getConfig(),
): Promise<CloudbaseInfoData> {
    const info = await createUsageService({
        config: {
            envId: config.envId,
            region: config.region,
            secretId: config.secretId,
            secretKey: config.secretKey,
            secretToken: null,
        },
        cache: createUsageCacheStore(),
        breaker: getBreaker(),
    }).getInfo(options)
    const storage = await queryStorageUsage(
        options,
        config,
        info.credits.periodStart,
        info.credits.periodEnd,
    )
    return { ...info, storage }
}
