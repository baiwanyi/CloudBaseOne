/**
 * 文件上传核心：按模块生效策略完成类型与大小预检、MD5 摘要、直传凭证、云存储直传与登记。
 * 复用约定：策略、凭证与登记经 fileService 调用 service 文件端点；媒体选择器与文件管理页共用本函数。
 * 关键约束：模块策略来自服务端（全局上限内收紧）；媒体走魔数判定，文档走魔数与 ZIP 目录校验；策略未放行时拒绝；未配置 VITE_FILE_DOMAIN 时拒绝伪造长期链接；上传失败不登记。
 */
import type { useCloudBase } from '@apps/cloudbase'
import { readMediaStorageBucket } from '@apps/cloudbase'
import { getUploadFileUrl, md5Hex } from '@apps/utils'
import { ALLOWED_UPLOAD_EXTENSIONS, UPLOAD_EXTENSION_MIME } from '@packages/contracts'
import type { FileItem, FileMediaExtension, FileModule, FileUploadExtension } from '@packages/contracts'
import { detectUploadMimeFromMagic, sanitizeFileName } from '@packages/shared-utils/media-verify'
import { fileService } from './file.service'

export type UploadStorageApp = ReturnType<typeof useCloudBase>['app']

const INSPECT_HEAD_BYTES = 1024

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

export interface UploadFileLibraryOptions {
    readonly module?: FileModule
    readonly fileName?: string
}

/** 预检文件、取直传凭证、上传到云存储并登记，返回文件记录 */
export async function uploadFileToLibrary(
    file: File,
    app: UploadStorageApp | null | undefined,
    options: UploadFileLibraryOptions = {},
): Promise<FileItem> {
    const module = options.module ?? 'attachment'
    const policy = await fileService.uploadPolicy(module)
    if (file.size <= 0 || file.size > policy.maxBytes) {
        const maxMegabytes = (policy.maxBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/u, '')
        throw new Error(`文件大小须大于 0 且不超过 ${maxMegabytes}MB`)
    }
    const bytes = new Uint8Array(await file.arrayBuffer())
    const nameExtension = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.') + 1).toLowerCase() : ''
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
    if (app === null || app === undefined) throw new Error('CloudBase 云存储未初始化')
    const checksum = md5Hex(bytes)
    const presign = await fileService.uploadToken({ module, md5: checksum, ext: candidate, sizeBytes: file.size })
    const fileUrl = getUploadFileUrl(presign.fileKey)
    const uploadResult = await app.storage
        .from(readMediaStorageBucket())
        .uploadToSignedUrl(presign.fileKey, presign.token, file, { contentType: detected })
    if (uploadResult.error !== null) throw new Error(uploadResult.error.message)
    if (uploadResult.data === null) throw new Error('云存储上传未返回文件路径')
    return fileService.record({
        fileName: sanitizeFileName(options.fileName ?? file.name) || '未命名文件',
        mimeType: detected,
        sizeBytes: file.size,
        fileUrl,
        storagePath: presign.fileKey,
        md5: checksum,
        module,
    })
}
