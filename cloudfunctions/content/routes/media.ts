/**
 * 媒体管理路由：presign/confirm 上传核验、长期链接、短期预览签名、引用查询与删除保护。
 * 复用约定：入参经 zod schema 校验，策略校验复用 cloudsdkone，魔数与文件尾复用 @packages/shared-utils，
 * 记录经 RPC 访问 PG，对象操作经 ContentStorage 端口完成。
 * 关键约束：服务端是 fileKey、大小、MIME 与上传者的唯一权威；无 uid 禁止登记；删除前校验 cms.upload_relations。
 */
import { assertPathInPrefix, validatePresignExpiry, validateUploadPolicy } from 'cloudsdkone'
import {
    ALLOWED_IMAGE_EXTENSIONS,
    ALLOWED_IMAGE_MIMES,
    IMAGE_EXTENSION_MIME,
    MAGIC_CHECK_LENGTH,
    MAX_PRESIGN_EXPIRY_SECONDS,
    MAX_UPLOAD_BYTES,
    PermissionCode,
    TAIL_CHECK_LENGTH,
} from '@packages/contracts'
import {
    detectImageMimeFromMagic,
    isValidImageTail,
    isValidWebpRiffSize,
    sanitizeFileName,
} from '@packages/shared-utils/media-verify'
import {
    mediaConfirmSchema,
    mediaIdSchema,
    mediaListSchema,
    mediaPresignSchema,
    mediaRelationsSchema,
    mediaSignSchema,
    mediaUpdateSchema,
    parseBody,
} from './fields'
import {
    CONTENT_ACTIONS,
    CONTENT_PATHS,
    adminGuards,
    handleRoute,
    mediaWriteGuards,
    okResult,
    type ContentRoute,
} from './shared'
import type { ContentRpc } from '../lib/rpc'
import type { SessionAuthStore } from '../lib/session-auth'
import type { ContentStorage } from '../lib/storage'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, CONTENT_MESSAGES, type ContentPayload } from '../lib/response'
import { StorageOperationError } from '../lib/storage'
import { requireTenant } from '../middleware'

const UPLOAD_POLICY = {
    allowedMimeTypes: [...ALLOWED_IMAGE_MIMES],
    allowedExtensions: [...ALLOWED_IMAGE_EXTENSIONS],
    maxFileSize: MAX_UPLOAD_BYTES,
}

function currentMonth(): string {
    const now = new Date()
    return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`
}

function mimeToExt(mimeType: string): string {
    if (mimeType === 'image/jpeg') return 'jpg'
    if (mimeType === 'image/png') return 'png'
    if (mimeType === 'image/gif') return 'gif'
    if (mimeType === 'image/bmp') return 'bmp'
    return 'webp'
}

function extOf(fileKey: string): string {
    const dot = fileKey.lastIndexOf('.')
    return dot === -1 ? '' : fileKey.slice(dot + 1).toLowerCase()
}

/** 构造长期 CDN 链接；域名缺失或非法时拒绝登记，不回退短期签名链接 */
function buildMediaUrl(domain: string | null, fileKey: string): string {
    if (domain === null) throw new ContentRequestError(500, 'INTERNAL_ERROR', CONTENT_MESSAGES.internal)
    let parsed: URL
    try {
        parsed = new URL(domain)
    } catch {
        throw new ContentRequestError(500, 'INTERNAL_ERROR', CONTENT_MESSAGES.internal)
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new ContentRequestError(500, 'INTERNAL_ERROR', CONTENT_MESSAGES.internal)
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/u, '')}/${fileKey}`
}

/** 核验失败立即清理云对象；清理失败输出 info 级摘要供孤儿清理任务处理 */
async function removeFailedObject(storage: ContentStorage, fileKey: string): Promise<void> {
    try {
        await storage.remove([fileKey])
    } catch (error) {
        console.info(
            JSON.stringify({
                '[content][孤儿对象]': '核验失败后清理云对象失败',
                code: error instanceof StorageOperationError ? error.code : 'UNKNOWN',
            }),
        )
    }
}

export function createMediaRoutes(
    rpc: ContentRpc,
    storage: ContentStorage,
    store: SessionAuthStore,
    mediaCdnDomain: string | null,
): readonly ContentRoute[] {
    const readGuards = () => adminGuards(store, PermissionCode.CONTENT_READ)
    const writeGuards = () => mediaWriteGuards(store)

    return [
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaPresign,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaPresign, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(mediaPresignSchema, ctx.request)
                    const ext = mimeToExt(input.mimeType)
                    const fileKey = `${tenantId}/${currentMonth()}/${input.md5}.${ext}`
                    assertPathInPrefix(fileKey, tenantId)
                    validateUploadPolicy(
                        {
                            cloudPath: fileKey,
                            mimeType: input.mimeType,
                            size: input.sizeBytes,
                        },
                        UPLOAD_POLICY,
                    )
                    const signed = await storage.createSignedUploadUrl(fileKey)
                    return okResult(
                        ctx.scope,
                        {
                            fileKey,
                            signedUrl: signed.signedUrl,
                            token: signed.token,
                            ext,
                        },
                        CONTENT_ACTIONS.adminMediaPresign,
                    )
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaConfirm,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaConfirm, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const uid = ctx.scope.uid
                    if (uid === null || uid.length === 0) {
                        throw new ContentRequestError(500, 'INTERNAL_ERROR', CONTENT_MESSAGES.internal)
                    }
                    const input = parseBody(mediaConfirmSchema, ctx.request)
                    assertPathInPrefix(input.fileKey, tenantId)
                    const expectedMime = IMAGE_EXTENSION_MIME[extOf(input.fileKey)]
                    if (
                        expectedMime === undefined ||
                        !(ALLOWED_IMAGE_MIMES as readonly string[]).includes(expectedMime)
                    ) {
                        await removeFailedObject(storage, input.fileKey)
                        throw new ContentRequestError(400, 'MEDIA_TYPE_UNSUPPORTED', CONTENT_MESSAGES.mediaUnsupported)
                    }
                    const size = await storage.info(input.fileKey)
                    if (size <= 0 || size > MAX_UPLOAD_BYTES || size !== input.sizeBytes) {
                        await removeFailedObject(storage, input.fileKey)
                        throw new ContentRequestError(400, 'MEDIA_VERIFY_FAILED', CONTENT_MESSAGES.mediaVerifyFailed)
                    }
                    const { head, tail } = await storage.readObjectHeadTail(
                        input.fileKey,
                        MAGIC_CHECK_LENGTH,
                        TAIL_CHECK_LENGTH,
                        MAX_UPLOAD_BYTES,
                    )
                    const detected = detectImageMimeFromMagic(head)
                    if (detected === null || detected !== expectedMime || detected !== input.mimeType) {
                        await removeFailedObject(storage, input.fileKey)
                        throw new ContentRequestError(400, 'MEDIA_TYPE_UNSUPPORTED', CONTENT_MESSAGES.mediaUnsupported)
                    }
                    if (
                        !isValidImageTail(detected, tail) ||
                        (detected === 'image/webp' && !isValidWebpRiffSize(head, size))
                    ) {
                        await removeFailedObject(storage, input.fileKey)
                        throw new ContentRequestError(400, 'MEDIA_VERIFY_FAILED', CONTENT_MESSAGES.mediaVerifyFailed)
                    }
                    const url = buildMediaUrl(mediaCdnDomain, input.fileKey)
                    const title = sanitizeFileName(input.originalName) || '未命名图片'
                    const id = await rpc.mediaRegister(
                        tenantId,
                        {
                            fileKey: input.fileKey,
                            url,
                            mimeType: detected,
                            sizeBytes: size,
                            width: input.width,
                            height: input.height,
                            title,
                        },
                        uid,
                    )
                    if (id === null) throw new ContentRequestError(500, 'INTERNAL_ERROR', CONTENT_MESSAGES.internal)
                    const item = await rpc.mediaGet(tenantId, id)
                    if (item === null) throw new ContentRequestError(500, 'INTERNAL_ERROR', CONTENT_MESSAGES.internal)
                    return okResult(
                        ctx.scope,
                        { ...item, url: buildMediaUrl(mediaCdnDomain, item.fileKey) },
                        CONTENT_ACTIONS.adminMediaConfirm,
                    )
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaSign,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaSign, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id, expiresInSeconds } = parseBody(mediaSignSchema, ctx.request)
                    const item = await rpc.mediaGet(tenantId, id)
                    if (item === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    const expiresIn = validatePresignExpiry(expiresInSeconds, MAX_PRESIGN_EXPIRY_SECONDS)
                    const url = await storage.createSignedUrl(item.fileKey, expiresIn)
                    return okResult(ctx.scope, { url, expiresIn }, CONTENT_ACTIONS.adminMediaSign)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaRelations,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaRelations, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(mediaRelationsSchema, ctx.request)
                    const item = await rpc.mediaGet(tenantId, id)
                    if (item === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    const items = await rpc.listUploadRelations(tenantId, id)
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.adminMediaRelations)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaList, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { limit, offset, mimeType, uploadedBy } = parseBody(mediaListSchema, ctx.request)
                    const result = await rpc.mediaList(tenantId, limit, offset, mimeType ?? '', uploadedBy)
                    return okResult(
                        ctx.scope,
                        { items: result.items, total: result.total },
                        CONTENT_ACTIONS.adminMediaList,
                    )
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaGet,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaGet, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(mediaIdSchema, ctx.request)
                    const item = await rpc.mediaGet(tenantId, id)
                    if (item === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    return okResult(ctx.scope, { item }, CONTENT_ACTIONS.adminMediaGet)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaUpdate,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaUpdate, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id, title } = parseBody(mediaUpdateSchema, ctx.request)
                    const updated = await rpc.mediaUpdate(tenantId, id, title)
                    if (updated === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    return okResult(ctx.scope, { id: updated }, CONTENT_ACTIONS.adminMediaUpdate)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMediaDelete,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminMediaDelete, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { id } = parseBody(mediaIdSchema, ctx.request)
                    const item = await rpc.mediaGet(tenantId, id)
                    if (item === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    const relations = await rpc.listUploadRelations(tenantId, id)
                    if (relations.length > 0) {
                        throw new ContentRequestError(409, 'MEDIA_IN_USE', CONTENT_MESSAGES.mediaInUse)
                    }
                    const deleted = await rpc.mediaDelete(tenantId, id)
                    if (deleted === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    try {
                        await storage.remove([deleted.fileKey])
                    } catch (error) {
                        console.info(
                            JSON.stringify({
                                '[content][孤儿对象]': '数据库记录删除后云对象删除失败',
                                code: error instanceof StorageOperationError ? error.code : 'UNKNOWN',
                            }),
                        )
                    }
                    return okResult(ctx.scope, { id: deleted.id }, CONTENT_ACTIONS.adminMediaDelete)
                }),
        },
    ]
}
