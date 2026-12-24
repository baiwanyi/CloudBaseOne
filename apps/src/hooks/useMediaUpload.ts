/**
 * 媒体上传核心：L1 前置预检 + presign → 直传 → confirm，返回登记后的 MediaItem。
 * 复用约定：复用 @apps/services 媒体端点、@apps/utils 的 md5Hex 与 @packages/shared-utils/media-verify 魔数检测。
 * 关键约束：fileKey 与 Content-Type 由服务端 presign 绑定，options 仅允许在服务端白名单内收窄。
 */
'use client'

import { useCallback, useState } from 'react'
import { useCloudBase } from '@apps/cloudbase'
import { contentAdminService } from '@apps/services'
import { md5Hex } from '@apps/utils'
import { ALLOWED_IMAGE_MIMES, MAGIC_CHECK_LENGTH, MAX_UPLOAD_BYTES, MEDIA_STORAGE_BUCKET } from '@packages/contracts'
import type { MediaItem, MediaUploadOptions } from '@packages/contracts'
import { detectImageMimeFromMagic, sanitizeFileName } from '@packages/shared-utils/media-verify'

export interface ResolvedMediaUploadOptions {
    readonly maxSizeBytes: number
    readonly mimeType: string
    readonly title: string
    readonly upsert: boolean
}

interface ImageSize {
    readonly width: number
    readonly height: number
}

export interface UseMediaUploadResult {
    upload: (file: File, overrides?: MediaUploadOptions) => Promise<MediaItem | null>
    isUploading: boolean
}

function normalizeMime(value: string): string {
    return value.split(';')[0]?.trim().toLowerCase() ?? ''
}

/** 解析上传 options：只允许收窄默认上限与 5 类图片白名单 */
export function resolveMediaUploadOptions(file: File, options?: MediaUploadOptions): ResolvedMediaUploadOptions {
    const maxSizeBytes = options?.maxSizeBytes ?? MAX_UPLOAD_BYTES
    if (!Number.isFinite(maxSizeBytes) || maxSizeBytes <= 0) {
        throw new Error('上传大小上限必须为正数')
    }
    const effectiveMaxSize = Math.min(Math.floor(maxSizeBytes), MAX_UPLOAD_BYTES)
    if (file.size > effectiveMaxSize) {
        const limitText = effectiveMaxSize >= 1024 * 1024
            ? `${Math.floor(effectiveMaxSize / 1024 / 1024)} MB`
            : `${Math.max(1, Math.floor(effectiveMaxSize / 1024))} KB`
        throw new Error(`单个文件不能超过 ${limitText}`)
    }
    const allowed = (options?.allowedMimeTypes ?? ALLOWED_IMAGE_MIMES).map(normalizeMime)
    if (allowed.some((mime) => !(ALLOWED_IMAGE_MIMES as readonly string[]).includes(mime))) {
        throw new Error('图片类型白名单不得放宽')
    }
    const mimeType = normalizeMime(options?.contentType ?? file.type)
    if (!allowed.includes(mimeType)) throw new Error('不支持的文件类型')
    const title = sanitizeFileName(options?.title ?? file.name)
    if (title.length === 0 || title.length > 200) {
        throw new Error('文件标题长度须为 1~200 个字符')
    }
    return { maxSizeBytes: effectiveMaxSize, mimeType, title, upsert: options?.upsert ?? false }
}

function readImageSize(file: File): Promise<ImageSize> {
    return new Promise((resolve) => {
        const objectUrl = URL.createObjectURL(file)
        const image = new Image()
        image.onload = (): void => {
            resolve({ width: image.naturalWidth, height: image.naturalHeight })
            URL.revokeObjectURL(objectUrl)
        }
        image.onerror = (): void => {
            resolve({ width: 0, height: 0 })
            URL.revokeObjectURL(objectUrl)
        }
        image.src = objectUrl
    })
}

/** 预检、计算摘要、直传并确认登记；失败直接上抛由调用方处理 */
export async function uploadMediaFile(
    file: File,
    app: ReturnType<typeof useCloudBase>['app'],
    options?: MediaUploadOptions,
): Promise<MediaItem> {
    const resolved = resolveMediaUploadOptions(file, options)
    const head = new Uint8Array(await file.slice(0, MAGIC_CHECK_LENGTH).arrayBuffer())
    const detected = detectImageMimeFromMagic(head)
    if (detected !== resolved.mimeType) throw new Error('文件内容与声明类型不符')
    if (app === null || app === undefined) throw new Error('CloudBase 云存储未初始化')
    const checksum = md5Hex(new Uint8Array(await file.arrayBuffer()))
    const presign = await contentAdminService.mediaPresign({
        fileName: resolved.title,
        md5: checksum,
        mimeType: resolved.mimeType,
        sizeBytes: file.size,
    })
    const uploadResult = await app.storage.from(MEDIA_STORAGE_BUCKET).uploadToSignedUrl(
        presign.fileKey,
        presign.token,
        file,
        { contentType: resolved.mimeType, ...(resolved.upsert ? { upsert: true } : {}) },
    )
    if (uploadResult.error !== null) throw new Error(uploadResult.error.message)
    if (uploadResult.data === null) throw new Error('云存储上传未返回文件路径')
    const size = await readImageSize(file)
    return contentAdminService.mediaConfirm({
        fileKey: presign.fileKey,
        originalName: resolved.title,
        sizeBytes: file.size,
        mimeType: resolved.mimeType,
        width: size.width,
        height: size.height,
    })
}

/** 对外单文件上传 Hook：返回登记后的 MediaItem，失败返回 null */
export function useMediaUpload(options?: MediaUploadOptions): UseMediaUploadResult {
    const { app } = useCloudBase()
    const [isUploading, setIsUploading] = useState(false)

    const upload = useCallback(async (file: File, overrides?: MediaUploadOptions): Promise<MediaItem | null> => {
        setIsUploading(true)
        try {
            return await uploadMediaFile(file, app, { ...options, ...overrides })
        } catch (error) {
            console.info(JSON.stringify({ '[media][上传失败]': error instanceof Error ? error.message : '未知错误' }))
            return null
        } finally {
            setIsUploading(false)
        }
    }, [app, options])

    return { upload, isUploading }
}
