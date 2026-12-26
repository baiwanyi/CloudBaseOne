/**
 * 共享日志存储适配：操作/错误/安全日志经 PG operation_log_insert 落库，失败队列保留文档库幂等写入。
 * 复用约定：落库经 cloudsdkone CloudBaseApp（GATEWAY）与 RdbService.rpc；失败队列复用 createLazyApp 写文档库集合。
 * 关键约束：只传脱敏后的标量与显式对象，不读取请求体与响应体；写入失败上抛，由编排层降级到失败队列。
 */
import { CloudBaseApp, DatabaseService, RdbService, isRecord } from 'cloudsdkone'
import { DEFAULT_TENANT_ID } from '@packages/contracts/tenant'
import { createLazyApp, type CloudBaseAppConfig } from './config'
import { redactSensitive } from './logging'
import { LOG_COLLECTIONS } from './logging.constants'
import type { FailedLogEntry, LogRecord, LogSink, SystemLogType } from './logging.types'

const MODULE_MAX_LENGTH = 128
const ACTION_MAX_LENGTH = 128
const TARGET_MAX_LENGTH = 128
const USER_MAX_LENGTH = 128
const METHOD_MAX_LENGTH = 16
const PATH_MAX_LENGTH = 512
const IP_MAX_LENGTH = 64
const MESSAGE_MAX_LENGTH = 2000

/** operation_log_insert 入参载荷：字段长度与 operation_log 表约束保持一致 */
export interface OperationLogPayload {
    readonly type: SystemLogType
    readonly userId: string | null
    readonly module: string
    readonly action: string
    readonly targetId: string | null
    readonly apiMethod: string | null
    readonly apiPath: string | null
    readonly ip: string | null
    readonly message: string
    readonly beforeJson: Record<string, unknown> | null
    readonly afterJson: Record<string, unknown> | null
}

function clip(value: string, maxLength: number): string {
    return value.length > maxLength ? value.slice(0, maxLength) : value
}

function optionalClip(value: string | null, maxLength: number): string | null {
    return value === null ? null : clip(value, maxLength)
}

/** 仅接受普通对象作为 Diff 摘要，写入前先做敏感键脱敏，SQL 侧再统一掩码 */
function toJsonObject(value: unknown): Record<string, unknown> | null {
    if (value === null || value === undefined || typeof value !== 'object' || Array.isArray(value)) return null
    const redacted = redactSensitive(value)
    return isRecord(redacted) ? redacted : null
}

function defaultMessage(record: LogRecord): string {
    const base = `${record.method} ${record.path}（HTTP ${record.status}）`
    if (record.type === 'error') return `接口异常：${base}`
    if (record.type === 'security') return `访问被拒绝：${base}`
    return base
}

/** 将完成钩子记录映射为 operation_log_insert 入参：超长字段截断、Diff 仅接受对象并先脱敏 */
export function toOperationLogPayload(record: LogRecord): OperationLogPayload {
    return {
        type: record.type,
        userId: optionalClip(record.uid, USER_MAX_LENGTH),
        module: clip(record.module, MODULE_MAX_LENGTH),
        action: clip(record.action, ACTION_MAX_LENGTH),
        targetId: optionalClip(record.targetId, TARGET_MAX_LENGTH),
        apiMethod: optionalClip(record.method, METHOD_MAX_LENGTH),
        apiPath: optionalClip(record.path, PATH_MAX_LENGTH),
        ip: optionalClip(record.ip, IP_MAX_LENGTH),
        message: clip(record.message ?? defaultMessage(record), MESSAGE_MAX_LENGTH),
        beforeJson: toJsonObject(record.before),
        afterJson: toJsonObject(record.after),
    }
}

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

/** 创建共享日志写入器：主日志走 PG RPC，失败队列继续写文档库集合 */
export function createLogSink(config: () => CloudBaseAppConfig): LogSink {
    const lazy = createLazyApp(config)
    const database = (): DatabaseService => lazy.getDatabase()
    let rdb: RdbService | null = null

    const getRdb = (): RdbService => {
        if (rdb === null) {
            const value = config()
            const app = CloudBaseApp.getInstance({
                env: value.envId,
                ...(value.region === null ? {} : { region: value.region }),
                ...(value.accessKey === null || value.accessKey === undefined ? {} : { accessKey: value.accessKey }),
                endPointMode: 'GATEWAY',
            })
            rdb = new RdbService(app)
        }
        return rdb
    }

    return {
        async write(record: LogRecord): Promise<void> {
            const response = await getRdb().rpc<unknown>('operation_log_insert', {
                p_tenant_id: record.tenantId ?? DEFAULT_TENANT_ID,
                p_payload: toOperationLogPayload(record),
            })
            if (response.error !== null) {
                throw new Error(response.error.message || '操作日志写入失败')
            }
            const data = response.data
            if (!isRecord(data) || data['ok'] !== true) {
                const message =
                    isRecord(data) && typeof data['message'] === 'string' ? data['message'] : '操作日志写入失败'
                throw new Error(message)
            }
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
