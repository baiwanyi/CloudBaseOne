/**
 * 文件路由：文件列表、详情、删除、直传凭证、直传登记、公开签名链接与用量统计。
 * 复用约定：入参经 zod 校验，管理端点要求 file:manage，签名端点匿名只读；上传人取自会话 uid、租户取自身份。
 * 关键约束：登记前必须通过对象大小、Magic Bytes 与文件尾核验；详情不存在返回 404；存在引用的文件删除以 409 透出。
 */
import { FileEndpoint } from '@packages/contracts/file'
import { parseBody, fileListSchema, fileRecordSchema, fileSignedUrlSchema, fileUploadTokenSchema, recordIdSchema } from './fields'
import {
    fileReadGuards,
    fileUploadGuards,
    fileWriteGuards,
    handleRoute,
    publicGuards,
    SERVICE_PATHS,
    type ServiceRoute,
} from './shared'
import type { ServiceRpc } from '../lib/rpc'
import type { ServiceStorage } from '../lib/storage'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { buildMediaUrl, buildUploadKey, normalizeStorageError, verifyUploadedImage } from '../lib/media'
import { notFoundResult, okResult, type ServicePayload } from '../lib/response'
import { requireTenant } from '../middleware'

const DEFAULT_SIGNED_URL_EXPIRES = 900

export interface FileRouteDeps {
    readonly storage: ServiceStorage
    readonly mediaCdnDomain: string | null
}

/** 创建文件域七条路由 */
export function createFileRoutes(rpc: ServiceRpc, deps: FileRouteDeps): readonly ServiceRoute[] {
    return [
        {
            method: 'POST',
            path: SERVICE_PATHS.fileList,
            guards: fileReadGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.LIST, async () => {
                    const input = parseBody(fileListSchema, ctx.request)
                    const data = await rpc.fileList(requireTenant(ctx.scope), input)
                    return okResult(ctx.scope, data, FileEndpoint.LIST)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.fileGet,
            guards: fileReadGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.GET, async () => {
                    const { id } = parseBody(recordIdSchema, ctx.request)
                    const data = await rpc.fileGet(requireTenant(ctx.scope), id)
                    if (data === null) return notFoundResult(ctx.scope)
                    return okResult(ctx.scope, data, FileEndpoint.GET)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.fileDelete,
            guards: fileWriteGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.DELETE, async () => {
                    const { id } = parseBody(recordIdSchema, ctx.request)
                    const data = await rpc.fileDelete(requireTenant(ctx.scope), id)
                    return okResult(ctx.scope, data, FileEndpoint.DELETE)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.fileRecord,
            guards: fileUploadGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.RECORD, async () => {
                    const input = parseBody(fileRecordSchema, ctx.request)
                    const tenantId = requireTenant(ctx.scope)
                    const mimeType = await verifyUploadedImage(
                        deps.storage,
                        tenantId,
                        input.storagePath,
                        input.mimeType,
                        input.sizeBytes,
                    )
                    const fileUrl = buildMediaUrl(deps.mediaCdnDomain, input.storagePath, input.fileUrl)
                    const data = await rpc.fileRecord(tenantId, {
                        ...input,
                        mimeType,
                        fileUrl,
                        uploaderId: ctx.scope.uid,
                    })
                    return okResult(ctx.scope, data, FileEndpoint.RECORD)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.fileUploadToken,
            guards: fileUploadGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.UPLOAD_TOKEN, async () => {
                    const input = parseBody(fileUploadTokenSchema, ctx.request)
                    const tenantId = requireTenant(ctx.scope)
                    const fileKey = buildUploadKey(tenantId, input.md5, input.ext)
                    let signed: { signedUrl: string; token: string }
                    try {
                        signed = await deps.storage.createSignedUploadUrl(tenantId, fileKey)
                    } catch (error) {
                        normalizeStorageError(error)
                    }
                    return okResult(
                        ctx.scope,
                        { fileKey, uploadUrl: signed.signedUrl, token: signed.token, ext: input.ext },
                        FileEndpoint.UPLOAD_TOKEN,
                    )
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.fileSignedUrl,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.SIGNED_URL, async () => {
                    const input = parseBody(fileSignedUrlSchema, ctx.request)
                    const tenantId = requireTenant(ctx.scope)
                    const file = await rpc.fileGet(tenantId, input.id)
                    if (file === null) return notFoundResult(ctx.scope)
                    const expiresIn = input.expiresInSeconds ?? DEFAULT_SIGNED_URL_EXPIRES
                    let url: string
                    try {
                        url = await deps.storage.createSignedUrl(tenantId, file.storagePath, expiresIn)
                    } catch (error) {
                        normalizeStorageError(error)
                    }
                    return okResult(ctx.scope, { url, expiresIn }, FileEndpoint.SIGNED_URL)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.fileUsage,
            guards: fileReadGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.USAGE, async () => {
                    const data = await rpc.fileUsage(requireTenant(ctx.scope))
                    return okResult(ctx.scope, data, FileEndpoint.USAGE)
                }),
        },
    ]
}
