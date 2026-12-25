/**
 * 内容云存储端口：基于 BucketStorageService 提供cms桶的预签名、对象核验、访问签名与孤儿清理。
 * 复用约定：复用 cloudsdkone 的 BucketStorageService 与 assertPathInPrefix 校验归属前缀，不重复实现路径与列举逻辑。
 * 关键约束：桶固定 cms、对象路径必须位于 FIXED_TENANT_ID 前缀内；存储异常保留底层 code，不伪装成限流。
 */
import { assertPathInPrefix, BucketStorageService, CloudBaseApp } from 'cloudsdkone'
import { FIXED_TENANT_ID, MEDIA_STORAGE_BUCKET } from '@packages/contracts'
import type { ContentFunctionConfig } from './config'
import type { OrphanCleanupResult } from 'cloudsdkone'

export interface SignedUpload {
    readonly signedUrl: string
    readonly token: string
}

export interface ObjectHeadTail {
    readonly head: Uint8Array
    readonly tail: Uint8Array
    readonly size: number
}

export interface OrphanCleanupOptions {
    readonly prefix: string
    readonly isReferenced: (fileKey: string) => boolean | Promise<boolean>
}

/** 云存储操作异常：保留底层错误码供错误归一与 info 级日志观测 */
export class StorageOperationError extends Error {
    readonly code: string

    constructor(action: string, code: string, message: string) {
        super(`${action}失败：${message}`)
        this.name = 'StorageOperationError'
        this.code = code
    }
}

export interface ContentStorage {
    createSignedUrl(fileKey: string, expiresInSeconds: number): Promise<string>
    createSignedUploadUrl(fileKey: string): Promise<SignedUpload>
    info(fileKey: string): Promise<number>
    readObjectHeadTail(
        fileKey: string,
        headLength: number,
        tailLength: number,
        maxSize: number,
    ): Promise<ObjectHeadTail>
    remove(fileKeys: readonly string[]): Promise<void>
    listPaths(prefix: string): Promise<readonly string[]>
    cleanupOrphans(options: OrphanCleanupOptions): Promise<OrphanCleanupResult>
}

interface StorageResult<T> {
    readonly data: T | null
    readonly error: { readonly message?: string; readonly code?: string } | null
}

function unwrap<T>(result: StorageResult<T>, action: string): T {
    if (result.error !== null) {
        throw new StorageOperationError(
            action,
            result.error.code ?? 'STORAGE_OPERATION_FAILED',
            result.error.message ?? '未知错误',
        )
    }
    if (result.data === null) throw new StorageOperationError(action, 'STORAGE_OPERATION_FAILED', '存储服务未返回数据')
    return result.data
}

/** 构造基于 CloudBase 云存储的媒体文件操作实现 */
export function createCloudBaseStorage(config: ContentFunctionConfig): ContentStorage {
    let cachedBucket: BucketStorageService | null = null

    const getBucket = (): BucketStorageService => {
        if (cachedBucket !== null) return cachedBucket
        const app = CloudBaseApp.getInstance({
            env: config.envId,
            ...(config.region === null ? {} : { region: config.region }),
            accessKey: config.apiKey,
        })
        cachedBucket = new BucketStorageService(app, {
            bucket: MEDIA_STORAGE_BUCKET,
            prefix: FIXED_TENANT_ID,
        })
        return cachedBucket
    }

    return {
        createSignedUrl: async (fileKey, expiresInSeconds) => {
            assertPathInPrefix(fileKey, FIXED_TENANT_ID)
            const result = await getBucket().createSignedUrl(fileKey, expiresInSeconds)
            return unwrap(result, '生成媒体访问链接').fullSignedURL
        },
        createSignedUploadUrl: async (fileKey) => {
            assertPathInPrefix(fileKey, FIXED_TENANT_ID)
            const result = await getBucket().createSignedUploadUrl(fileKey)
            const data = unwrap(result, '生成上传凭据')
            return { signedUrl: data.fullSignedURL, token: data.token }
        },
        info: async (fileKey) => {
            assertPathInPrefix(fileKey, FIXED_TENANT_ID)
            const data = unwrap(await getBucket().info(fileKey), '读取媒体对象信息')
            if (typeof data.size !== 'number' || data.size < 0) {
                throw new StorageOperationError('读取媒体对象信息', 'STORAGE_OPERATION_FAILED', '对象大小未知')
            }
            return data.size
        },
        readObjectHeadTail: async (fileKey, headLength, tailLength, maxSize) => {
            assertPathInPrefix(fileKey, FIXED_TENANT_ID)
            const blob = unwrap(await getBucket().download(fileKey), '读取媒体对象')
            const bytes = new Uint8Array(await blob.arrayBuffer())
            if (bytes.length === 0 || bytes.length > maxSize) {
                throw new StorageOperationError('读取媒体对象', 'MEDIA_SIZE_EXCEEDED', '对象大小不符合限制')
            }
            return {
                head: bytes.slice(0, headLength),
                tail: bytes.slice(Math.max(0, bytes.length - tailLength)),
                size: bytes.length,
            }
        },
        remove: async (fileKeys) => {
            for (const fileKey of fileKeys) assertPathInPrefix(fileKey, FIXED_TENANT_ID)
            if (fileKeys.length === 0) return
            unwrap(await getBucket().remove(fileKeys), '删除媒体文件')
        },
        listPaths: async (prefix) => (await getBucket().listPaths(prefix)).paths,
        cleanupOrphans: async (options) => getBucket().cleanupOrphans(options),
    }
}
