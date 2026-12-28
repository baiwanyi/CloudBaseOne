/**
 * 孤儿媒体对象清理：按 cbos.file.storage_path 对照云存储桶（MEDIA_STORAGE_BUCKET，默认 cbos）内对象，删除未登记对象。
 * 复用约定：复用 cloudsdkone 的 BucketStorageService.cleanupOrphans 与 RdbService.rpc 批量查询已登记路径。
 * 关键约束：仅扫描 uploads/{DEFAULT_TENANT_ID} 前缀；RPC 或存储异常直接上抛，不静默吞掉。
 */
import { BucketStorageService, CloudBaseApp, RdbService } from 'cloudsdkone'
import { DEFAULT_TENANT_ID } from '@packages/contracts'
import { readStorageBucket, type CloudBaseAppConfig } from '@packages/fn'

export interface OrphanCleanupSummary {
    readonly scanned: number
    readonly deleted: readonly string[]
    readonly isTruncated: boolean
}

/** 列出桶内对象并对照 PG 登记记录，清理未登记对象 */
export async function cleanupOrphanMedia(config: CloudBaseAppConfig): Promise<OrphanCleanupSummary> {
    const app = CloudBaseApp.getInstance({
        env: config.envId,
        ...(config.region === null ? {} : { region: config.region }),
        ...(config.accessKey === null || config.accessKey === undefined ? {} : { accessKey: config.accessKey }),
    })
    const rdb = new RdbService(app)
    const prefix = `uploads/${DEFAULT_TENANT_ID}`
    const bucket = new BucketStorageService(app, {
        bucket: readStorageBucket(),
        prefix,
    })

    const known = new Set<string>()
    const listed = await bucket.listPaths(prefix)
    for (let start = 0; start < listed.paths.length; start += 100) {
        const chunk = listed.paths.slice(start, start + 100)
        const response = await rdb.rpc<unknown>('file_orphan_check', {
            p_tenant_id: DEFAULT_TENANT_ID,
            p_paths: chunk,
        })
        if (response.error !== null) throw new Error(response.error.message || '查询已登记文件失败')
        if (Array.isArray(response.data)) {
            for (const key of response.data) {
                if (typeof key === 'string') known.add(key)
            }
        }
    }

    const result = await bucket.cleanupOrphans({
        prefix,
        isReferenced: (path) => known.has(path),
    })
    return { scanned: result.scanned, deleted: result.deleted, isTruncated: result.isTruncated }
}
