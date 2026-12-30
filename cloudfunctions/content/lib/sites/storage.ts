/**
 * 静态站点存储端口：按配置的云存储桶（MEDIA_STORAGE_BUCKET，默认 cbos）访问，按对象键前缀隔离公开页面与私有产物。
 * 复用约定：复用 cloudsdkone 的 BucketStorageService 与 assertObjectPath，不重复实现路径与列举逻辑。
 * 关键约束：公开页面写站点对象根，快照/预览/模板包/上传包统一写 sites/<siteId>/private/；存储异常保留底层错误码；签名上传与预览链接返回给浏览器，SDK 须显式走公网网关以免生成 VPC 内网域名。
 */
import { assertObjectPath, BucketStorageService, CloudBaseApp } from 'cloudsdkone'
import type { ContentFunctionConfig } from '../config'
import { ContentRequestError } from '../response'

interface StorageResult<T> {
    readonly data: T | null
    readonly error: { readonly message?: string; readonly code?: string } | null
}

export interface SignedUpload {
    readonly signedUrl: string
    readonly token: string
}

export interface SiteStorage {
    publicUpload(siteId: number, objectKey: string, body: string | Uint8Array, contentType: string): Promise<void>
    publicDownload(siteId: number, objectKey: string): Promise<Uint8Array>
    publicRemove(siteId: number, objectKeys: readonly string[]): Promise<void>
    publicList(siteId: number, prefix: string): Promise<readonly string[]>
    publicUrl(siteId: number, objectKey: string): string
    privateUpload(siteId: number, objectKey: string, body: string | Uint8Array, contentType: string): Promise<void>
    privateDownload(siteId: number, objectKey: string): Promise<Uint8Array>
    privateRemove(siteId: number, objectKeys: readonly string[]): Promise<void>
    privateList(siteId: number, prefix: string): Promise<readonly string[]>
    privateSignedUploadUrl(siteId: number, objectKey: string): Promise<SignedUpload>
    privateSignedUrls(
        siteId: number, objectKeys: readonly string[], expiresInSeconds: number, prefix?: string,
    ): Promise<Record<string, string>>
}

function unwrap<T>(result: StorageResult<T>, action: string): T {
    if (result.error !== null) {
        const code = result.error.code ?? 'STORAGE_OPERATION_FAILED'
        throw new ContentRequestError(502, 'SITE_STORAGE_FAILED', `${action}失败（${code}）`)
    }
    if (result.data === null) {
        throw new ContentRequestError(502, 'SITE_STORAGE_FAILED', `${action}未返回数据`)
    }
    return result.data
}

function contentTypeOf(path: string): string {
    if (path.endsWith('.html')) return 'text/html; charset=utf-8'
    if (path.endsWith('.css')) return 'text/css; charset=utf-8'
    if (path.endsWith('.js')) return 'application/javascript; charset=utf-8'
    if (path.endsWith('.json')) return 'application/json; charset=utf-8'
    if (path.endsWith('.xml')) return 'application/xml; charset=utf-8'
    if (path.endsWith('.txt')) return 'text/plain; charset=utf-8'
    if (path.endsWith('.svg')) return 'image/svg+xml'
    if (path.endsWith('.png')) return 'image/png'
    if (path.endsWith('.jpg') || path.endsWith('.jpeg')) return 'image/jpeg'
    if (path.endsWith('.webp')) return 'image/webp'
    if (path.endsWith('.ico')) return 'image/x-icon'
    if (path.endsWith('.woff2')) return 'font/woff2'
    return 'application/octet-stream'
}

/** 构造按配置桶访问的站点存储实现 */
export function createCloudBaseStorage(config: ContentFunctionConfig): SiteStorage {
    const app = CloudBaseApp.getInstance({
        env: config.envId,
        ...(config.region === null ? {} : { region: config.region }),
        accessKey: config.apiKey,
        access: 'public',
    })
    const bucket = new BucketStorageService(app, { bucket: config.storageBucket })

    const upload = async (
        service: BucketStorageService,
        objectKey: string,
        body: string | Uint8Array,
        contentType: string,
        action: string,
    ): Promise<void> => {
        assertObjectPath(objectKey)
        unwrap(
            await service.upload(objectKey, body, { contentType, upsert: true }),
            action,
        )
    }
    const download = async (
        service: BucketStorageService,
        objectKey: string,
        action: string,
    ): Promise<Uint8Array> => {
        assertObjectPath(objectKey)
        const blob = unwrap(await service.download(objectKey), action)
        return new Uint8Array(await blob.arrayBuffer())
    }
    const remove = async (service: BucketStorageService, objectKeys: readonly string[], action: string): Promise<void> => {
        if (objectKeys.length === 0) return
        for (const key of objectKeys) assertObjectPath(key)
        unwrap(await service.remove(objectKeys), action)
    }
    const listAll = async (service: BucketStorageService, prefix: string, action: string): Promise<readonly string[]> => {
        const paths: string[] = []
        let cursor: string | undefined
        for (let page = 0; page < 100; page += 1) {
            const result = await service.list(prefix, {
                limit: 1000,
                ...(cursor === undefined ? {} : { cursor }),
            })
            for (const entry of result.data?.objects ?? []) {
                if (typeof entry.name === 'string') paths.push(entry.name)
            }
            if (!result.data?.hasNext || result.data.nextCursor === undefined || result.data.nextCursor === null) break
            cursor = result.data.nextCursor
        }
        if (cursor !== undefined) {
            throw new ContentRequestError(502, 'SITE_STORAGE_FAILED', `${action}列举结果过多，已截断`)
        }
        return paths
    }

    const publicKey = (siteId: number, objectKey: string): string => `sites/${siteId}/public/${objectKey}`
    const privateKey = (siteId: number, objectKey: string): string => `sites/${siteId}/private/${objectKey}`
    const listRelative = async (
        siteId: number, prefix: string, scope: 'public' | 'private', action: string,
    ): Promise<readonly string[]> => {
        const base = scope === 'public' ? publicKey(siteId, '') : privateKey(siteId, '')
        const paths = await listAll(bucket, `${base}${prefix}`, action)
        return paths.map((path) => (path.startsWith(base) ? path.slice(base.length) : path))
    }

    return {
        publicUpload: (siteId, objectKey, body, contentType) =>
            upload(bucket, publicKey(siteId, objectKey), body, contentType || contentTypeOf(objectKey), '写入站点对象'),
        publicDownload: (siteId, objectKey) => download(bucket, publicKey(siteId, objectKey), '读取站点对象'),
        publicRemove: (siteId, objectKeys) =>
            remove(bucket, objectKeys.map((key) => publicKey(siteId, key)), '删除站点对象'),
        publicList: (siteId, prefix) => listRelative(siteId, prefix, 'public', '列举站点对象'),
        publicUrl: (siteId, objectKey) => {
            assertObjectPath(publicKey(siteId, objectKey))
            return bucket.getPublicUrl(publicKey(siteId, objectKey)).data.publicUrl
        },
        privateUpload: (siteId, objectKey, body, contentType) =>
            upload(bucket, privateKey(siteId, objectKey), body, contentType || contentTypeOf(objectKey), '写入私有对象'),
        privateDownload: (siteId, objectKey) => download(bucket, privateKey(siteId, objectKey), '读取私有对象'),
        privateRemove: (siteId, objectKeys) =>
            remove(bucket, objectKeys.map((key) => privateKey(siteId, key)), '删除私有对象'),
        privateList: (siteId, prefix) => listRelative(siteId, prefix, 'private', '列举私有对象'),
        privateSignedUploadUrl: async (siteId, objectKey) => {
            const data = unwrap(
                await bucket.createSignedUploadUrl(privateKey(siteId, objectKey)),
                '生成私有上传凭据',
            )
            return { signedUrl: data.fullSignedURL, token: data.token }
        },
        privateSignedUrls: async (siteId, objectKeys, expiresInSeconds, prefix = '') => {
            if (objectKeys.length === 0) return {}
            const prefixed = objectKeys.map((key) => privateKey(siteId, `${prefix}${key}`))
            const result = unwrap(
                await bucket.createSignedUrls(prefixed, expiresInSeconds),
                '生成预览签名链接',
            )
            const mapping: Record<string, string> = {}
            const sitePrefix = privateKey(siteId, '')
            for (const item of result) {
                if (item.error !== null || item.fullSignedURL === null) continue
                const relative = item.path.startsWith(sitePrefix) ? item.path.slice(sitePrefix.length) : item.path
                mapping[relative.startsWith(prefix) ? relative.slice(prefix.length) : relative] = item.fullSignedURL
            }
            return mapping
        },
    }
}
