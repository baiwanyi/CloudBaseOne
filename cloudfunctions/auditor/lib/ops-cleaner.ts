/**
 * 运维过期数据清理：按保留期清理超期操作日志，并删除过期或已删除快照的云对象与元数据。
 * 复用约定：经 RdbService.rpc 调用 ops 清理 RPC，快照对象删除复用 BucketStorageService。
 * 关键约束：仅清理默认租户；快照对象删除失败的记录保留元数据等待下次重试；RPC 异常直接上抛。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { BucketStorageService, CloudBaseApp, RdbService } from 'cloudsdkone'
import { DEFAULT_TENANT_ID, MEDIA_STORAGE_BUCKET } from '@packages/contracts'
import type { CloudBaseAppConfig } from '@packages/fn'

export const LOG_RETENTION_DAYS = 90
const SNAPSHOT_BATCH_SIZE = 20
const SNAPSHOT_MAX_ROUNDS = 5

export interface OpsCleanupSummary {
    readonly expiredLogs: number
    readonly expiredSnapshots: number
}

export interface RetentionSettings {
    readonly logRetentionDays: number
    readonly snapshotRetentionDays: number
}

interface ExpiredSnapshot {
    readonly id: number
    readonly storageKey: string | null
}

function createApp(config: CloudBaseAppConfig): CloudBaseApp {
    return CloudBaseApp.getInstance({
        env: config.envId,
        ...(config.region === null ? {} : { region: config.region }),
        ...(config.accessKey === null || config.accessKey === undefined ? {} : { accessKey: config.accessKey }),
    })
}

function summarize(message: string): string {
    return message.length > 200 ? message.slice(0, 200) : message
}

/** 清理超过保留期的操作日志，返回删除条数 */
export async function cleanupExpiredOperationLogs(
    config: CloudBaseAppConfig,
    retentionDays: number = LOG_RETENTION_DAYS,
): Promise<number> {
    const rdb = new RdbService(createApp(config))
    const response = await rdb.rpc<unknown>('operation_log_cleanup', {
        p_tenant_id: DEFAULT_TENANT_ID,
        p_retention_days: retentionDays,
    })
    if (response.error !== null) throw new Error(response.error.message || '清理过期日志失败')
    const data = response.data
    if (!isRecord(data) || data['ok'] !== true) {
        throw new Error(isRecord(data) && typeof data['message'] === 'string' ? data['message'] : '清理过期日志失败')
    }
    const deleted = data['deleted']
    return typeof deleted === 'number' && Number.isFinite(deleted) ? deleted : 0
}

/** 清理过期或已删除快照：先删云对象，再删元数据；对象删除失败的快照保留至下次重试 */
export async function cleanupExpiredSnapshots(config: CloudBaseAppConfig): Promise<number> {
    const app = createApp(config)
    const rdb = new RdbService(app)
    const bucket = new BucketStorageService(app, {
        bucket: MEDIA_STORAGE_BUCKET,
        prefix: `snapshots/${DEFAULT_TENANT_ID}`,
    })
    let purgedTotal = 0
    for (let round = 0; round < SNAPSHOT_MAX_ROUNDS; round += 1) {
        const listed = await rdb.rpc<unknown>('ops_expired_snapshots', {
            p_tenant_id: DEFAULT_TENANT_ID,
            p_limit: SNAPSHOT_BATCH_SIZE,
        })
        if (listed.error !== null) throw new Error(listed.error.message || '查询过期快照失败')
        const data = listed.data
        if (!isRecord(data) || !Array.isArray(data['items'])) throw new Error('查询过期快照返回结构异常')
        const items: ExpiredSnapshot[] = data['items']
            .filter(isRecord)
            .map((item) => ({
                id: typeof item['id'] === 'number' ? item['id'] : 0,
                storageKey:
                    typeof item['storageKey'] === 'string' && item['storageKey'].length > 0
                        ? item['storageKey']
                        : null,
            }))
            .filter((item) => item.id > 0)
        if (items.length === 0) break

        const purgedIds: number[] = []
        for (const item of items) {
            if (item.storageKey === null) {
                purgedIds.push(item.id)
                continue
            }
            try {
                const removed = await bucket.remove([item.storageKey])
                if (removed.error !== null) {
                    console.info(
                        JSON.stringify({
                            '[auditor][快照清理]': '删除快照对象失败，保留元数据重试',
                            snapshotId: item.id,
                            reason: summarize(removed.error.message),
                        }),
                    )
                    continue
                }
                purgedIds.push(item.id)
            } catch (error) {
                console.info(
                    JSON.stringify({
                        '[auditor][快照清理]': '删除快照对象异常，保留元数据重试',
                        snapshotId: item.id,
                        reason: error instanceof Error ? summarize(error.message) : '未知异常',
                    }),
                )
            }
        }
        if (purgedIds.length === 0) break

        const purged = await rdb.rpc<unknown>('ops_purge_snapshots', {
            p_tenant_id: DEFAULT_TENANT_ID,
            p_ids: purgedIds,
        })
        if (purged.error !== null) throw new Error(purged.error.message || '清理过期快照失败')
        const purgedData = purged.data
        if (!isRecord(purgedData) || purgedData['ok'] !== true) throw new Error('清理过期快照失败')
        const deleted = typeof purgedData['deleted'] === 'number' ? purgedData['deleted'] : 0
        purgedTotal += deleted
        if (items.length < SNAPSHOT_BATCH_SIZE || deleted === 0) break
    }
    return purgedTotal
}

/** 读取日志与快照保留天数配置；合法区间 1~3650 天，缺失或非法回落默认 90/30 天 */
export async function readRetentionSettings(config: CloudBaseAppConfig): Promise<RetentionSettings> {
    const rdb = new RdbService(createApp(config))
    const response = await rdb.rpc<unknown>('ops_retention_settings', { p_tenant_id: DEFAULT_TENANT_ID })
    if (response.error !== null) throw new Error(response.error.message || '读取运维保留期配置失败')
    const data = response.data
    if (!isRecord(data)) throw new Error('读取运维保留期配置返回结构异常')
    const logDays = data['logRetentionDays']
    const snapshotDays = data['snapshotRetentionDays']
    return {
        logRetentionDays:
            typeof logDays === 'number' && Number.isInteger(logDays) && logDays >= 1 && logDays <= 3650
                ? logDays
                : LOG_RETENTION_DAYS,
        snapshotRetentionDays:
            typeof snapshotDays === 'number' &&
            Number.isInteger(snapshotDays) &&
            snapshotDays >= 1 &&
            snapshotDays <= 3650
                ? snapshotDays
                : 30,
    }
}

/** 执行运维过期数据清理（日志 + 快照） */
export async function cleanupExpiredOperationData(config: CloudBaseAppConfig): Promise<OpsCleanupSummary> {
    const settings = await readRetentionSettings(config)
    const expiredLogs = await cleanupExpiredOperationLogs(config, settings.logRetentionDays)
    const expiredSnapshots = await cleanupExpiredSnapshots(config)
    return { expiredLogs, expiredSnapshots }
}
