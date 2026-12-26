/**
 * 文件上传辅助：MD5 分桶路径、CDN 链接拼接与已上传对象的 Magic Bytes 与尾部完整性核验。
 * 复用约定：魔数与文件尾校验复用 @packages/shared-utils/media-verify，路径归属校验复用 cloudsdkone。
 * 关键约束：对象必须位于 uploads/{tenantId} 前缀内；核验失败清理新对象且清理异常仅记 info 日志。
 */
import { assertPathInPrefix } from 'cloudsdkone'
import {
    ALLOWED_IMAGE_EXTENSIONS,
    ALLOWED_IMAGE_MIMES,
    IMAGE_EXTENSION_MIME,
    MAGIC_CHECK_LENGTH,
    MAX_UPLOAD_BYTES,
    TAIL_CHECK_LENGTH,
} from '@packages/contracts'
import {
    detectImageMimeFromMagic,
    isValidImageTail,
    isValidWebpRiffSize,
} from '@packages/shared-utils/media-verify'
import { ServiceRequestError, SERVICE_MESSAGES } from './response'
import { StorageOperationError, type ServiceStorage } from './storage'

/** 上传对象根目录前缀 */
export const UPLOAD_ROOT = 'uploads'

export function buildUploadKey(tenantId: number, md5: string, ext: string): string {
    return `${UPLOAD_ROOT}/${tenantId}/${md5.slice(0, 2)}/${md5}.${ext}`
}

export function extOf(fileKey: string): string {
    const dot = fileKey.lastIndexOf('.')
    return dot === -1 ? '' : fileKey.slice(dot + 1).toLowerCase()
}

/** 拼接 CDN 长期链接；配置域名非法时返回 500，不回退短期签名链接 */
export function buildMediaUrl(domain: string | null, fileKey: string, fallbackUrl: string): string {
    if (domain === null) return fallbackUrl
    let parsed: URL
    try {
        parsed = new URL(domain)
    } catch {
        throw new ServiceRequestError(500, 'INTERNAL_ERROR', SERVICE_MESSAGES.internal)
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new ServiceRequestError(500, 'INTERNAL_ERROR', SERVICE_MESSAGES.internal)
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/u, '')}/${fileKey}`
}

/** 校验登记路径归属与扩展名白名单；不合法时抛 400 */
export function assertUploadedPath(tenantId: number, fileKey: string): string {
    try {
        assertPathInPrefix(fileKey, `${UPLOAD_ROOT}/${tenantId}`)
    } catch {
        throw new ServiceRequestError(400, 'PATH_FORBIDDEN', '存储路径不合法')
    }
    const ext = extOf(fileKey)
    if (!(ALLOWED_IMAGE_EXTENSIONS as readonly string[]).includes(ext)) {
        throw new ServiceRequestError(400, 'MEDIA_TYPE_UNSUPPORTED', '文件类型不支持')
    }
    const expected = IMAGE_EXTENSION_MIME[ext]
    if (expected === undefined || !(ALLOWED_IMAGE_MIMES as readonly string[]).includes(expected)) {
        throw new ServiceRequestError(400, 'MEDIA_TYPE_UNSUPPORTED', '文件类型不支持')
    }
    return expected
}

/** 存储异常归一为 503 并输出 info 级摘要，保留底层 code 便于观测 */
export function normalizeStorageError(error: unknown): never {
    if (error instanceof StorageOperationError) {
        console.info(JSON.stringify({ '[service][存储异常]': error.message, code: error.code }))
        throw new ServiceRequestError(503, 'STORAGE_UNAVAILABLE', '存储服务暂不可用')
    }
    throw error
}

async function removeFailedObject(storage: ServiceStorage, tenantId: number, fileKey: string): Promise<void> {
    try {
        await storage.remove(tenantId, fileKey)
    } catch (error) {
        console.info(
            JSON.stringify({
                '[service][孤儿对象]': '核验失败后清理云对象失败',
                code: error instanceof StorageOperationError ? error.code : 'UNKNOWN',
            }),
        )
    }
}

/** 读取对象并校验大小、魔数与文件尾；不合法时清理对象并抛 400，返回检测到的真实 MIME */
export async function verifyUploadedImage(
    storage: ServiceStorage,
    tenantId: number,
    fileKey: string,
    declaredMime: string,
    declaredSize: number,
): Promise<string> {
    const expectedMime = assertUploadedPath(tenantId, fileKey)
    let size: number
    try {
        size = await storage.info(tenantId, fileKey)
    } catch (error) {
        normalizeStorageError(error)
    }
    if (size <= 0 || size > MAX_UPLOAD_BYTES || size !== declaredSize) {
        await removeFailedObject(storage, tenantId, fileKey)
        throw new ServiceRequestError(400, 'MEDIA_VERIFY_FAILED', '文件大小校验失败')
    }
    let head: Uint8Array
    let tail: Uint8Array
    try {
        const headTail = await storage.readObjectHeadTail(
            tenantId,
            fileKey,
            MAGIC_CHECK_LENGTH,
            TAIL_CHECK_LENGTH,
            MAX_UPLOAD_BYTES,
        )
        head = headTail.head
        tail = headTail.tail
    } catch (error) {
        normalizeStorageError(error)
    }
    const detected = detectImageMimeFromMagic(head)
    if (detected === null || detected !== expectedMime || detected !== declaredMime) {
        await removeFailedObject(storage, tenantId, fileKey)
        throw new ServiceRequestError(400, 'MEDIA_TYPE_UNSUPPORTED', '文件类型不支持')
    }
    if (!isValidImageTail(detected, tail) || (detected === 'image/webp' && !isValidWebpRiffSize(head, size))) {
        await removeFailedObject(storage, tenantId, fileKey)
        throw new ServiceRequestError(400, 'MEDIA_VERIFY_FAILED', '文件内容校验失败')
    }
    return detected
}
