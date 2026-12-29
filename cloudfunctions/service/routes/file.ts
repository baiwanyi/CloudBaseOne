/**
 * 文件路由：文件列表、详情、删除、直传凭证、直传登记、公开签名链接、用量统计、模块目录管理与声明同步。
 * 复用约定：入参经 zod 校验，管理端点要求 file:manage，签名与目录端点匿名只读；上传人取自会话 uid、租户取自身份，上传策略按模块在全局范围内收紧。
 * 关键约束：登记前必须通过模块策略、对象大小、Magic Bytes 与文件尾核验；模块归属由数据库启用目录校验；删除先校验引用再清理云存储对象，存在引用的文件/模块删除以 409 透出。
 */
import type { FileModuleOption, FileModulePolicy, FileUploadPolicy } from '@packages/contracts'
import { FileEndpoint } from '@packages/contracts/file'
import {
    parseBody,
    fileListSchema,
    fileModuleDeleteSchema,
    fileModuleSyncSchema,
    fileModuleUpsertSchema,
    fileRecordSchema,
    fileSignedUrlSchema,
    fileUploadPolicySchema,
    fileUploadTokenSchema,
    recordIdSchema,
} from './fields'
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
import {
    assertModulePolicyAllowed,
    assertUploadKeyMatches,
    buildMediaUrl,
    buildUploadKey,
    buildUploadPolicy,
    normalizeStorageError,
    removeStorageObject,
    verifyUploadedFile,
} from '../lib/media'
import { notFoundResult, okResult, ServiceRequestError, type ServicePayload } from '../lib/response'
import { requireTenant } from '../middleware'

const DEFAULT_SIGNED_URL_EXPIRES = 900

export interface FileRouteDeps {
    readonly storage: ServiceStorage
    readonly mediaCdnDomain: string | null
    readonly storageBucket: string
}

/** 去重模块策略中的白名单数组，保持声明顺序 */
function sanitizePolicy(policy: FileModulePolicy | undefined): FileModulePolicy | undefined {
    if (policy === undefined) return undefined
    return {
        ...(policy.allowedMimes === undefined ? {} : { allowedMimes: [...new Set(policy.allowedMimes)] }),
        ...(policy.allowedExtensions === undefined
            ? {}
            : { allowedExtensions: [...new Set(policy.allowedExtensions)] }),
    }
}

/** 读取启用模块，缺失或停用时拒绝 */
async function loadEnabledModule(rpc: ServiceRpc, tenantId: number, key: string): Promise<FileModuleOption> {
    const items = await rpc.fileModuleList(tenantId)
    const found = items.find((item) => item.key === key)
    if (found === undefined) throw new ServiceRequestError(400, 'INVALID_MODULE', '文件归属模块未启用')
    return found
}

/** 创建文件域路由 */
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
                    const tenantId = requireTenant(ctx.scope)
                    const file = await rpc.fileGet(tenantId, id)
                    if (file === null) return notFoundResult(ctx.scope)
                    const data = await rpc.fileDelete(tenantId, id)
                    await removeStorageObject(deps.storage, tenantId, file.storagePath)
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
                    const moduleKey = input.module ?? 'attachment'
                    const module = await loadEnabledModule(rpc, tenantId, moduleKey)
                    const policy = buildUploadPolicy(module)
                    assertModulePolicyAllowed(policy, input.mimeType, input.storagePath)
                    if (input.sizeBytes > policy.maxBytes) {
                        throw new ServiceRequestError(400, 'MEDIA_VERIFY_FAILED', '文件大小超出模块上限')
                    }
                    assertUploadKeyMatches(tenantId, input.storagePath, input.md5)
                    const mimeType = await verifyUploadedFile(
                        deps.storage,
                        tenantId,
                        input.storagePath,
                        input.mimeType,
                        input.sizeBytes,
                        policy.maxBytes,
                    )
                    const fileUrl = buildMediaUrl(deps.mediaCdnDomain, deps.storageBucket, input.storagePath)
                    const data = await rpc.fileRecord(tenantId, {
                        ...input,
                        module: moduleKey,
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
                    const module = await loadEnabledModule(rpc, tenantId, input.module)
                    const policy = buildUploadPolicy(module)
                    if (!policy.allowedExtensions.includes(input.ext)) {
                        throw new ServiceRequestError(400, 'MEDIA_TYPE_UNSUPPORTED', '文件类型不在模块允许范围')
                    }
                    if (input.sizeBytes !== undefined && input.sizeBytes > policy.maxBytes) {
                        throw new ServiceRequestError(400, 'INVALID_SIZE', '文件大小超出模块上限')
                    }
                    const fileKey = buildUploadKey(tenantId, input.md5, input.ext)
                    let signed: { signedUrl: string; token: string }
                    try {
                        signed = await deps.storage.createSignedUploadUrl(tenantId, fileKey, { upsert: true })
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
        {
            method: 'POST',
            path: SERVICE_PATHS.fileModules,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.MODULES, async () => {
                    const items = await rpc.fileModuleList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, { items }, FileEndpoint.MODULES)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.fileUploadPolicy,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.UPLOAD_POLICY, async () => {
                    const input = parseBody(fileUploadPolicySchema, ctx.request)
                    const tenantId = requireTenant(ctx.scope)
                    const module =
                        input.module === undefined ? null : await loadEnabledModule(rpc, tenantId, input.module)
                    const policy: FileUploadPolicy = buildUploadPolicy(module)
                    return okResult(ctx.scope, policy, FileEndpoint.UPLOAD_POLICY)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.fileModuleUpsert,
            guards: fileWriteGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.MODULE_UPSERT, async () => {
                    const input = parseBody(fileModuleUpsertSchema, ctx.request)
                    const policy = sanitizePolicy(input.policy)
                    const data = await rpc.fileModuleUpsert(requireTenant(ctx.scope), {
                        ...input,
                        ...(policy === undefined ? {} : { policy }),
                    })
                    return okResult(ctx.scope, { item: data }, FileEndpoint.MODULE_UPSERT)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.fileModuleDelete,
            guards: fileWriteGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.MODULE_DELETE, async () => {
                    const { key } = parseBody(fileModuleDeleteSchema, ctx.request)
                    const data = await rpc.fileModuleDelete(requireTenant(ctx.scope), key)
                    return okResult(ctx.scope, data, FileEndpoint.MODULE_DELETE)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.fileModuleAdminList,
            guards: fileReadGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.MODULE_ADMIN_LIST, async () => {
                    const items = await rpc.fileModuleAdminList(requireTenant(ctx.scope))
                    return okResult(ctx.scope, { items }, FileEndpoint.MODULE_ADMIN_LIST)
                }),
        },
        {
            method: 'POST',
            path: SERVICE_PATHS.fileModuleSync,
            guards: fileWriteGuards(),
            handler: async (ctx): Promise<DispatchResult<ServicePayload>> =>
                handleRoute(ctx.scope, FileEndpoint.MODULE_SYNC, async () => {
                    const { modules } = parseBody(fileModuleSyncSchema, ctx.request)
                    const sanitized = modules.map((item) => {
                        const policy = sanitizePolicy(item.policy)
                        return { ...item, ...(policy === undefined ? {} : { policy }) }
                    })
                    const data = await rpc.fileModuleSync(requireTenant(ctx.scope), sanitized)
                    return okResult(ctx.scope, data, FileEndpoint.MODULE_SYNC)
                }),
        },
    ]
}
