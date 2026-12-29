/**
 * 文件上传核心：按模块生效策略完成类型与大小预检、MD5 摘要、直传凭证、签名 URL 直传与登记。
 * 复用约定：策略、凭证与登记经 fileService 调用 service 文件端点；媒体选择器与文件管理页共用本函数；
 * 云存储直传使用 XHR PUT 表单到服务端签发的 uploadUrl，并通过 onProgress 回报 0-100 的上传进度。
 * 关键约束：模块策略来自服务端（全局上限内收紧）；对象路径由服务端签发且不含租户与摘要；媒体走魔数判定，
 * 文档走魔数与 ZIP 目录校验；策略未放行时拒绝；直传超时后失败并提示；上传失败不登记。
 */
import { md5Hex } from '@apps/utils'
import { ALLOWED_UPLOAD_EXTENSIONS, UPLOAD_EXTENSION_MIME } from '@packages/contracts'
import type { FileItem, FileMediaExtension, FileModule, FileUploadExtension } from '@packages/contracts'
import { formatFileSize } from '@packages/shared-utils/format'
import { detectUploadMimeFromMagic, sanitizeFileName } from '@packages/shared-utils/media-verify'
import { fileService } from './file.service'

const INSPECT_HEAD_BYTES = 1024
const UPLOAD_CACHE_CONTROL_SECONDS = '3600'
const UPLOAD_TIMEOUT_MS = 120_000

const EXT_BY_MIME: Readonly<Record<string, FileMediaExtension>> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/bmp': 'bmp',
    'image/webp': 'webp',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/ogg': 'ogg',
}

function isUploadExtension(value: string): value is FileUploadExtension {
    return ALLOWED_UPLOAD_EXTENSIONS.some((item) => item === value)
}

function buildSignedUploadUrl(uploadUrl: string, token: string): string {
    if (uploadUrl.includes('token=')) return uploadUrl
    return `${uploadUrl}${uploadUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`
}

interface SignedUploadTarget {
    readonly uploadUrl: string
    readonly token: string
}

/** 按官方 SDK 的签名直传表单格式以 XHR PUT，额外获取上传进度 */
function uploadSignedFile(
    presign: SignedUploadTarget,
    file: File,
    contentType: string,
    onProgress?: (percent: number) => void,
): Promise<void> {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest()
        xhr.open('PUT', buildSignedUploadUrl(presign.uploadUrl, presign.token))
        xhr.timeout = UPLOAD_TIMEOUT_MS
        xhr.upload.onprogress = (event: ProgressEvent): void => {
            if (!event.lengthComputable || event.total <= 0) return
            onProgress?.(Math.min(100, Math.round((event.loaded / event.total) * 100)))
        }
        xhr.onload = (): void => {
            if (xhr.status >= 200 && xhr.status < 300) {
                onProgress?.(100)
                resolve()
                return
            }
            let message = `云存储上传失败（HTTP ${xhr.status}）`
            try {
                const payload: unknown = JSON.parse(xhr.responseText)
                if (typeof payload === 'object' && payload !== null && 'message' in payload) {
                    const candidate = payload.message
                    if (typeof candidate === 'string' && candidate.trim().length > 0) {
                        message = candidate.trim().slice(0, 200)
                    }
                }
            } catch {
                // 响应不是 JSON 时保留 HTTP 兜底文案
            }
            reject(new Error(message))
        }
        xhr.ontimeout = (): void => {
            reject(new Error('云存储上传超时，请重试'))
        }
        xhr.onerror = (): void => {
            reject(new Error('云存储上传失败：网络异常'))
        }
        const formData = new FormData()
        formData.append('cacheControl', UPLOAD_CACHE_CONTROL_SECONDS)
        formData.append('contentType', contentType)
        formData.append('', file)
        xhr.send(formData)
    })
}

export interface UploadFileLibraryOptions {
    readonly module?: FileModule
    readonly fileName?: string
    /** 直传进度回调：0-100 的整数百分比 */
    readonly onProgress?: (percent: number) => void
}

/** 预检文件、取直传凭证、上传到云存储并登记，返回文件记录 */
export async function uploadFileToLibrary(file: File, options: UploadFileLibraryOptions = {}): Promise<FileItem> {
    const module = options.module ?? 'attachment'
    const policy = await fileService.uploadPolicy(module)
    if (file.size <= 0 || file.size > policy.maxBytes) {
        throw new Error(`文件大小须大于 0 且不超过 ${formatFileSize(policy.maxBytes)}`)
    }
    const declaredName = sanitizeFileName(options.fileName ?? file.name) || '未命名文件'
    const bytes = new Uint8Array(await file.arrayBuffer())
    const nameExtension = declaredName.includes('.')
        ? declaredName.slice(declaredName.lastIndexOf('.') + 1).toLowerCase()
        : ''
    const detected = detectUploadMimeFromMagic(bytes.subarray(0, INSPECT_HEAD_BYTES), nameExtension, bytes)
    if (detected === null) throw new Error('仅支持白名单内的图片、视频与 PDF/Office 文档')
    const mediaExtension = EXT_BY_MIME[detected]
    const candidate = mediaExtension ?? nameExtension
    if (!isUploadExtension(candidate) || UPLOAD_EXTENSION_MIME[candidate] !== detected) {
        throw new Error('文件内容与扩展名不一致')
    }
    if (!policy.allowedMimes.includes(detected) || !policy.allowedExtensions.includes(candidate)) {
        throw new Error('文件类型不在当前模块允许范围')
    }
    const checksum = md5Hex(bytes)
    const presign = await fileService.uploadToken({ module, ext: candidate, sizeBytes: file.size })
    await uploadSignedFile(presign, file, detected, options.onProgress)
    return fileService.record({
        fileName: declaredName,
        mimeType: detected,
        sizeBytes: file.size,
        storagePath: presign.fileKey,
        md5: checksum,
        module,
    })
}
