/**
 * 文件云存储端口：基于 BucketStorageService 提供上传签名、短期读取签名、对象核验与清理。
 * 复用约定：复用 cloudsdkone 的 BucketStorageService 与前缀校验，不重复实现路径与列举逻辑。
 * 关键约束：桶名取自配置 storageBucket（MEDIA_STORAGE_BUCKET，默认 cbos），对象必须位于 uploads 前缀内（对象路径不含租户，租户归属由数据库记录承担）；存储异常保留底层 code 供路由观测；签名链接返回给浏览器，SDK 须显式走公网网关以免生成 VPC 内网域名。
 */
import { assertPathInPrefix, BucketStorageService, CloudBaseApp } from 'cloudsdkone'
import type { ServiceFunctionConfig } from './config'

/** 上传对象根目录前缀：与对象路径生成保持一致 */
const UPLOAD_PREFIX = 'uploads'

export interface SignedUpload {
    readonly signedUrl: string
    readonly token: string
}

export interface ObjectHeadTail {
    readonly head: Uint8Array
    readonly tail: Uint8Array
    readonly size: number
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

export interface ServiceStorage {
    createSignedUploadUrl(fileKey: string, options?: { readonly upsert?: boolean }): Promise<SignedUpload>
    createSignedUrl(fileKey: string, expiresInSeconds: number): Promise<string>
    info(fileKey: string): Promise<number>
    readObject(fileKey: string, maxSize: number): Promise<Uint8Array>
    readObjectHeadTail(
        fileKey: string,
        headLength: number,
        tailLength: number,
        maxSize: number,
    ): Promise<ObjectHeadTail>
    remove(fileKey: string): Promise<void>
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

/** 构造基于 CloudBase 云存储的文件操作实现 */
export function createCloudBaseStorage(config: ServiceFunctionConfig): ServiceStorage {
    let cachedBucket: BucketStorageService | null = null

    const getBucket = (): BucketStorageService => {
        if (cachedBucket !== null) return cachedBucket
        const app = CloudBaseApp.getInstance({
            env: config.envId,
            ...(config.region === null ? {} : { region: config.region }),
            accessKey: config.apiKey,
            access: 'public',
        })
        cachedBucket = new BucketStorageService(app, {
            bucket: config.storageBucket,
            prefix: UPLOAD_PREFIX,
        })
        return cachedBucket
    }

    return {
        createSignedUploadUrl: async (fileKey, options) => {
            assertPathInPrefix(fileKey, UPLOAD_PREFIX)
            const result = await getBucket().createSignedUploadUrl(fileKey, options)
            const data = unwrap(result, '生成上传凭据')
            return { signedUrl: data.fullSignedURL, token: data.token }
        },
        createSignedUrl: async (fileKey, expiresInSeconds) => {
            assertPathInPrefix(fileKey, UPLOAD_PREFIX)
            const result = await getBucket().createSignedUrl(fileKey, expiresInSeconds)
            return unwrap(result, '生成文件访问链接').fullSignedURL
        },
        info: async (fileKey) => {
            assertPathInPrefix(fileKey, UPLOAD_PREFIX)
            const data = unwrap(await getBucket().info(fileKey), '读取文件对象信息')
            if (typeof data.size !== 'number' || data.size < 0) {
                throw new StorageOperationError('读取文件对象信息', 'STORAGE_OPERATION_FAILED', '对象大小未知')
            }
            return data.size
        },
        readObject: async (fileKey, maxSize) => {
            assertPathInPrefix(fileKey, UPLOAD_PREFIX)
            const blob = unwrap(await getBucket().download(fileKey), '读取文件对象')
            const bytes = new Uint8Array(await blob.arrayBuffer())
            if (bytes.length === 0 || bytes.length > maxSize) {
                throw new StorageOperationError('读取文件对象', 'MEDIA_SIZE_EXCEEDED', '对象大小不符合限制')
            }
            return bytes
        },
        readObjectHeadTail: async (fileKey, headLength, tailLength, maxSize) => {
            assertPathInPrefix(fileKey, UPLOAD_PREFIX)
            const blob = unwrap(await getBucket().download(fileKey), '读取文件对象')
            const bytes = new Uint8Array(await blob.arrayBuffer())
            if (bytes.length === 0 || bytes.length > maxSize) {
                throw new StorageOperationError('读取文件对象', 'MEDIA_SIZE_EXCEEDED', '对象大小不符合限制')
            }
            return {
                head: bytes.slice(0, headLength),
                tail: bytes.slice(Math.max(0, bytes.length - tailLength)),
                size: bytes.length,
            }
        },
        remove: async (fileKey) => {
            assertPathInPrefix(fileKey, UPLOAD_PREFIX)
            unwrap(await getBucket().remove([fileKey]), '删除文件')
        },
    }
}
