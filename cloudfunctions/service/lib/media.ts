/**
 * 文件上传辅助：MD5 分桶路径、CDN 链接拼接与已上传对象的魔数、ZIP 目录与文件尾完整性核验。
 * 复用约定：魔数、ZIP 目录与文件尾校验复用 @packages/shared-utils/media-verify，路径归属校验复用 cloudsdkone；模块策略在全局白名单与上限内收紧。
 * 关键约束：对象必须位于 uploads/{tenantId} 前缀内；核验失败清理新对象且清理异常仅记 info 日志；模块策略不得放大全局上限。
 */
import { assertPathInPrefix } from 'cloudsdkone'
import {
    ALLOWED_UPLOAD_EXTENSIONS,
    ALLOWED_UPLOAD_MIMES,
    IMAGE_PROCESS_OPTION_KEYS,
    MAX_PRESIGN_EXPIRY_SECONDS,
    MAX_UPLOAD_BYTES,
    UPLOAD_EXTENSION_MIME,
} from '@packages/contracts'
import type { FileModuleOption, FileUploadPolicy } from '@packages/contracts'
import { detectUploadMimeFromMagic, isValidUploadTail, isValidWebpRiffSize } from '@packages/shared-utils/media-verify'
import { ServiceRequestError, SERVICE_MESSAGES } from './response'
import { StorageOperationError, type ServiceStorage } from './storage'

/** 内容核验读取头尾字节上限 */
const INSPECT_BYTES = 1024

/** 上传对象根目录前缀 */
export const UPLOAD_ROOT = 'uploads'

export function buildUploadKey(tenantId: number, md5: string, ext: string): string {
    return `${UPLOAD_ROOT}/${tenantId}/${md5.slice(0, 2)}/${md5}.${ext}`
}

export function extOf(fileKey: string): string {
    const dot = fileKey.lastIndexOf('.')
    return dot === -1 ? '' : fileKey.slice(dot + 1).toLowerCase()
}

/** 拼接 CDN 长期链接；配置域名非法或缺失时返回 500，不接受客户端传入的地址 */
export function buildMediaUrl(domain: string | null, bucket: string, fileKey: string): string {
    if (domain === null) throw new ServiceRequestError(500, 'INTERNAL_ERROR', SERVICE_MESSAGES.internal)
    let parsed: URL
    try {
        parsed = new URL(domain)
    } catch {
        throw new ServiceRequestError(500, 'INTERNAL_ERROR', SERVICE_MESSAGES.internal)
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new ServiceRequestError(500, 'INTERNAL_ERROR', SERVICE_MESSAGES.internal)
    }
    const base = `${parsed.origin}${parsed.pathname.replace(/\/+$/u, '')}`
    return `${base}/${bucket}/${fileKey}`
}

/** 按全局上限与模块策略计算生效上传策略：大小取较小值，MIME/扩展名取全局与模块交集 */
export function buildUploadPolicy(module?: FileModuleOption | null): FileUploadPolicy {
    const globalMimes: readonly string[] = ALLOWED_UPLOAD_MIMES
    const globalExtensions: readonly string[] = ALLOWED_UPLOAD_EXTENSIONS
    const moduleMimes = module?.policy?.allowedMimes
    const moduleExtensions = module?.policy?.allowedExtensions
    const allowedMimes =
        moduleMimes !== undefined && moduleMimes.length > 0
            ? globalMimes.filter((item) => moduleMimes.includes(item))
            : [...globalMimes]
    const allowedExtensions =
        moduleExtensions !== undefined && moduleExtensions.length > 0
            ? globalExtensions.filter((item) => moduleExtensions.includes(item))
            : [...globalExtensions]
    const maxBytes =
        module?.maxBytes !== undefined &&
        module.maxBytes !== null &&
        module.maxBytes > 0 &&
        module.maxBytes < MAX_UPLOAD_BYTES
            ? module.maxBytes
            : MAX_UPLOAD_BYTES
    return {
        maxBytes,
        allowedMimes,
        allowedExtensions,
        maxPresignExpirySeconds: MAX_PRESIGN_EXPIRY_SECONDS,
        imageProcessOptionKeys: IMAGE_PROCESS_OPTION_KEYS,
        ...(module === undefined || module === null ? {} : { module: module.key }),
    }
}

/** 校验声明类型与存储路径扩展名落在生效策略内，不通过抛 400 */
export function assertModulePolicyAllowed(policy: FileUploadPolicy, mimeType: string, storagePath: string): void {
    if (!policy.allowedMimes.includes(mimeType)) {
        throw new ServiceRequestError(400, 'MEDIA_TYPE_UNSUPPORTED', '文件类型不在模块允许范围')
    }
    if (!policy.allowedExtensions.includes(extOf(storagePath))) {
        throw new ServiceRequestError(400, 'MEDIA_TYPE_UNSUPPORTED', '文件类型不在模块允许范围')
    }
}

/** 校验登记路径归属与扩展名白名单；不合法时抛 400 */
export function assertUploadedPath(tenantId: number, fileKey: string): string {
    try {
        assertPathInPrefix(fileKey, `${UPLOAD_ROOT}/${tenantId}`)
    } catch {
        throw new ServiceRequestError(400, 'PATH_FORBIDDEN', '存储路径不合法')
    }
    const ext = extOf(fileKey)
    if (!(ALLOWED_UPLOAD_EXTENSIONS as readonly string[]).includes(ext)) {
        throw new ServiceRequestError(400, 'MEDIA_TYPE_UNSUPPORTED', '文件类型不支持')
    }
    const expected = UPLOAD_EXTENSION_MIME[ext]
    if (expected === undefined || !(ALLOWED_UPLOAD_MIMES as readonly string[]).includes(expected)) {
        throw new ServiceRequestError(400, 'MEDIA_TYPE_UNSUPPORTED', '文件类型不支持')
    }
    return expected
}

/** 校验登记摘要与内容寻址路径一致；摘要与路径不符时抛 400 */
export function assertUploadKeyMatches(tenantId: number, fileKey: string, md5: string): void {
    const expected = buildUploadKey(tenantId, md5.toLowerCase(), extOf(fileKey))
    if (fileKey !== expected) {
        throw new ServiceRequestError(400, 'PATH_FORBIDDEN', '存储路径与文件摘要不匹配')
    }
}

/** 存储异常归一为 503 并输出 info 级摘要，保留底层 code 便于观测 */
export function normalizeStorageError(error: unknown): never {
    if (error instanceof StorageOperationError) {
        console.info(JSON.stringify({ '[service][存储异常]': error.message, code: error.code }))
        throw new ServiceRequestError(503, 'STORAGE_UNAVAILABLE', '存储服务暂不可用')
    }
    throw error
}

/** 清理云对象：失败仅记 info 日志，交由 auditor 孤儿清理兜底 */
export async function removeStorageObject(
    storage: ServiceStorage,
    tenantId: number,
    fileKey: string,
): Promise<void> {
    try {
        await storage.remove(tenantId, fileKey)
    } catch (error) {
        console.info(
            JSON.stringify({
                '[service][孤儿对象]': '清理云对象失败',
                code: error instanceof StorageOperationError ? error.code : 'UNKNOWN',
            }),
        )
    }
}

/** 读取对象并校验大小、魔数、ZIP 结构与文件尾；不合法时清理对象并抛 400，返回检测到的真实 MIME */
export async function verifyUploadedFile(
    storage: ServiceStorage,
    tenantId: number,
    fileKey: string,
    declaredMime: string,
    declaredSize: number,
    maxBytes: number = MAX_UPLOAD_BYTES,
): Promise<string> {
    const expectedMime = assertUploadedPath(tenantId, fileKey)
    let bytes: Uint8Array
    try {
        bytes = await storage.readObject(tenantId, fileKey, maxBytes)
    } catch (error) {
        normalizeStorageError(error)
    }
    const size = bytes.length
    if (size <= 0 || size > maxBytes || size !== declaredSize) {
        await removeStorageObject(storage, tenantId, fileKey)
        throw new ServiceRequestError(400, 'MEDIA_VERIFY_FAILED', '文件大小校验失败')
    }
    const head = bytes.subarray(0, Math.min(INSPECT_BYTES, bytes.length))
    const tail = bytes.subarray(Math.max(0, bytes.length - INSPECT_BYTES))
    const detected = detectUploadMimeFromMagic(head, extOf(fileKey), bytes)
    if (detected === null || detected !== expectedMime || detected !== declaredMime) {
        await removeStorageObject(storage, tenantId, fileKey)
        throw new ServiceRequestError(400, 'MEDIA_TYPE_UNSUPPORTED', '文件类型不支持')
    }
    if (!isValidUploadTail(detected, tail, bytes) || (detected === 'image/webp' && !isValidWebpRiffSize(head, size))) {
        await removeStorageObject(storage, tenantId, fileKey)
        throw new ServiceRequestError(400, 'MEDIA_VERIFY_FAILED', '文件内容校验失败')
    }
    return detected
}
