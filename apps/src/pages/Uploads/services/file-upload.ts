/**
 * 文件上传核心：图片与视频大小及 Magic Bytes 预检、MD5 摘要、直传凭证、云存储直传与登记。
 * 复用约定：凭证与登记经 fileService 调用 service 文件端点；媒体选择器与文件管理页共用本函数。
 * 关键约束：仅 5 类图片与 3 类视频白名单；未配置 VITE_FILE_DOMAIN 时拒绝伪造长期链接；上传失败不登记。
 */
import type { useCloudBase } from '@apps/cloudbase'
import { getUploadFileUrl, md5Hex } from '@apps/utils'
import { MAGIC_CHECK_LENGTH, MAX_UPLOAD_BYTES, MEDIA_STORAGE_BUCKET } from '@packages/contracts'
import type { FileItem, FileMediaExtension, FileModule } from '@packages/contracts'
import { detectMediaMimeFromMagic, sanitizeFileName } from '@packages/shared-utils/media-verify'
import { fileService } from './file.service'

export type UploadStorageApp = ReturnType<typeof useCloudBase>['app']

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

export interface UploadFileLibraryOptions {
    readonly module?: FileModule
    readonly fileName?: string
}

/** 预检图片、取直传凭证、上传到云存储并登记，返回文件记录 */
export async function uploadFileToLibrary(
    file: File,
    app: UploadStorageApp | null | undefined,
    options: UploadFileLibraryOptions = {},
): Promise<FileItem> {
    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) throw new Error('文件大小须大于 0 且不超过 10MB')
    const head = new Uint8Array(await file.slice(0, MAGIC_CHECK_LENGTH).arrayBuffer())
    const detected = detectMediaMimeFromMagic(head)
    const ext = detected === null ? undefined : EXT_BY_MIME[detected]
    if (detected === null || ext === undefined) throw new Error('仅支持 JPEG/PNG/GIF/BMP/WebP 图片与 MP4/WebM/OGG 视频')
    if (app === null || app === undefined) throw new Error('CloudBase 云存储未初始化')
    const module = options.module ?? 'attachment'
    const checksum = md5Hex(new Uint8Array(await file.arrayBuffer()))
    const presign = await fileService.uploadToken({ module, md5: checksum, ext })
    const fileUrl = getUploadFileUrl(presign.fileKey)
    const uploadResult = await app.storage
        .from(MEDIA_STORAGE_BUCKET)
        .uploadToSignedUrl(presign.fileKey, presign.token, file, { contentType: detected })
    if (uploadResult.error !== null) throw new Error(uploadResult.error.message)
    if (uploadResult.data === null) throw new Error('云存储上传未返回文件路径')
    return fileService.record({
        fileName: sanitizeFileName(options.fileName ?? file.name) || '未命名图片',
        mimeType: detected,
        sizeBytes: file.size,
        fileUrl,
        storagePath: presign.fileKey,
        md5: checksum,
        module,
    })
}
