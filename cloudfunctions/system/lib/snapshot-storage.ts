/**
 * 运维快照云存储端口：向 cms 桶上传与删除加密快照对象。
 * 复用约定：经 cloudsdkone BucketStorageService 按租户前缀 snapshots/{tenantId} 访问，对象键由本模块统一生成。
 * 关键约束：桶固定 cms，对象必须位于对应租户前缀内；存储失败保留 code 供上层记 info 摘要并归一错误。
 */
import { assertPathInPrefix, BucketStorageService, CloudBaseApp } from 'cloudsdkone'
import { MEDIA_STORAGE_BUCKET } from '@packages/contracts'
import type { SystemFunctionConfig } from './config'

export interface SnapshotStorage {
    upload(tenantId: number, objectKey: string, body: Uint8Array): Promise<void>
    download(tenantId: number, objectKey: string): Promise<Uint8Array>
    remove(tenantId: number, objectKey: string): Promise<void>
}

export class SnapshotStorageError extends Error {
    readonly code: string

    constructor(action: string, code: string, message: string) {
        super(`${action}失败：${message}`)
        this.name = 'SnapshotStorageError'
        this.code = code
    }
}

export function buildSnapshotObjectKey(tenantId: number, snapshotId: number): string {
    return `snapshots/${tenantId}/${snapshotId}.json.enc`
}

interface StorageResult<T> {
    readonly data: T | null
    readonly error: { readonly message?: string; readonly code?: string } | null
}

function unwrap<T>(result: StorageResult<T>, action: string): T {
    if (result.error !== null) {
        throw new SnapshotStorageError(
            action,
            result.error.code ?? 'STORAGE_OPERATION_FAILED',
            result.error.message ?? '未知错误',
        )
    }
    if (result.data === null) {
        throw new SnapshotStorageError(action, 'STORAGE_OPERATION_FAILED', '存储服务未返回数据')
    }
    return result.data
}

export function createSnapshotStorage(config: SystemFunctionConfig): SnapshotStorage {
    const buckets = new Map<number, BucketStorageService>()

    const getBucket = (tenantId: number): BucketStorageService => {
        const cached = buckets.get(tenantId)
        if (cached !== undefined) return cached
        const app = CloudBaseApp.getInstance({
            env: config.envId,
            ...(config.region === null ? {} : { region: config.region }),
            ...(config.accessKey === null || config.accessKey === undefined ? {} : { accessKey: config.accessKey }),
        })
        const bucket = new BucketStorageService(app, {
            bucket: MEDIA_STORAGE_BUCKET,
            prefix: `snapshots/${tenantId}`,
        })
        buckets.set(tenantId, bucket)
        return bucket
    }

    return {
        upload: async (tenantId, objectKey, body) => {
            assertPathInPrefix(objectKey, `snapshots/${tenantId}`)
            unwrap(
                await getBucket(tenantId).upload(objectKey, body, {
                    contentType: 'application/octet-stream',
                    upsert: true,
                }),
                '上传快照对象',
            )
        },
        download: async (tenantId, objectKey) => {
            assertPathInPrefix(objectKey, `snapshots/${tenantId}`)
            const blob = unwrap(
                await getBucket(tenantId).download(objectKey),
                '下载快照对象',
            )
            if (!(blob instanceof Blob)) {
                throw new SnapshotStorageError('下载快照对象', 'STORAGE_OPERATION_FAILED', '快照对象不是二进制流')
            }
            return new Uint8Array(await blob.arrayBuffer())
        },
        remove: async (tenantId, objectKey) => {
            assertPathInPrefix(objectKey, `snapshots/${tenantId}`)
            unwrap(await getBucket(tenantId).remove([objectKey]), '删除快照对象')
        },
    }
}
