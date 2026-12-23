/**
 * 共享日志存储适配：基于 CloudBase 文档库实现系统日志与失败队列的幂等写入。
 * 复用约定：SDK 句柄复用 createLazyApp，集合名与保留期取自 logging.constants。
 * 关键约束：主键以 requestId 派生，重复写入不覆盖；集合缺失时自动建表；写入失败上抛，由编排层降级到失败队列。
 */
import { DatabaseService, isRecord } from 'cloudsdkone'
import { createLazyApp, type CloudBaseAppConfig } from './config'
import { LOG_COLLECTIONS, LOG_LIMITS } from './logging.constants'
import type { FailedLogEntry, LogRecord, LogSink } from './logging.types'

/** 判定重复主键错误：生产环境 message 可能泛化，须同时检查 code */
function isDuplicateKeyError(error: unknown): boolean {
    const code = isRecord(error) ? Reflect.get(error, 'code') : undefined
    const data = isRecord(error) ? Reflect.get(error, 'data') : undefined
    const dataCode = isRecord(data) ? Reflect.get(data, 'code') : undefined
    const codeText = [code, dataCode].filter((item): item is string => typeof item === 'string')
        .join(' ').toUpperCase()
    const message = error instanceof Error ? `${error.name} ${error.message}`.toUpperCase() : ''
    return codeText.includes('DUPLICATE') || codeText.includes('ALREADY_EXIST')
        || message.includes('DUPLICATE') || message.includes('ALREADY') || message.includes('PRIMARY KEY')
}

/** 判定集合不存在错误：生产环境 message 可能泛化，须同时检查 code */
function isCollectionMissingError(error: unknown): boolean {
    const code = isRecord(error) ? Reflect.get(error, 'code') : undefined
    const data = isRecord(error) ? Reflect.get(error, 'data') : undefined
    const dataCode = isRecord(data) ? Reflect.get(data, 'code') : undefined
    const codeText = [code, dataCode].filter((item): item is string => typeof item === 'string')
        .join(' ').toUpperCase()
    const message = error instanceof Error ? error.message : ''
    return codeText.includes('COLLECTION_NOT_EXIST') || codeText.includes('TABLE_NOT_EXIST')
        || /db or table not exist|collection.*not exist|table not exist/iu.test(message)
}

function isTableExistsError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : ''
    return /table\s+exist|already\s+exist|已存在/iu.test(message)
}

/** 集合不存在时自动建表并重试写入 */
async function withCollection(
    database: DatabaseService,
    name: string,
    run: () => Promise<void>,
): Promise<void> {
    try {
        await run()
    } catch (error) {
        if (!isCollectionMissingError(error)) throw error
        try {
            await database.createCollection(name)
        } catch (createError) {
            if (!isTableExistsError(createError)) throw createError
        }
        await run()
    }
}

/** 创建共享日志写入器：集合名与保留期均来自常量，写入幂等 */
export function createLogSink(config: () => CloudBaseAppConfig): LogSink {
    const lazy = createLazyApp(config)
    const database = (): DatabaseService => lazy.getDatabase()

    return {
        async write(record: LogRecord): Promise<void> {
            const isAccess = record.type === 'access'
            const collection = isAccess ? LOG_COLLECTIONS.accessLogs : LOG_COLLECTIONS.operationLogs
            const id = `${isAccess ? 'access' : 'audit'}_${record.requestId}_${record.type}`
            const retentionMs = isAccess ? LOG_LIMITS.accessRetentionMs : LOG_LIMITS.operationRetentionMs
            await withCollection(database(), collection, async () => {
                try {
                    await database().collection(collection).add({
                        ...record,
                        _id: id,
                        _expireAt: record.timestamp + retentionMs,
                    })
                } catch (error) {
                    if (isDuplicateKeyError(error)) return
                    throw error
                }
            })
        },
        async writeFailure(entry: FailedLogEntry): Promise<void> {
            const id = `failed_${entry.requestId}_${entry.kind}`
            await withCollection(database(), LOG_COLLECTIONS.failedQueue, async () => {
                try {
                    await database().collection(LOG_COLLECTIONS.failedQueue).add({ ...entry, _id: id })
                } catch (error) {
                    if (isDuplicateKeyError(error)) return
                    throw error
                }
            })
        },
    }
}
