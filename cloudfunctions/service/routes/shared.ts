/**
 * 路由公共构造：服务函数统一的路由类型、守卫组合与错误归一。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：文件管理端点要求 file:manage，公开签名端点匿名只读免会话。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { normalizeRouteError, type ServicePayload } from '../lib/response'
import {
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    createUploadRateGuard,
    type ServiceScope,
} from '../middleware'

export type ServiceRoute = RouteDefinition<ServiceScope, ServicePayload>

export function fileReadGuards(): readonly HttpGuard<ServiceScope>[] {
    return [createCidrGuard(), createJsonGuard(), createRateGuard('read'), createSessionGuard(), createTenantGuard()]
}

export function fileWriteGuards(): readonly HttpGuard<ServiceScope>[] {
    return [createCidrGuard(), createJsonGuard(), createRateGuard('write'), createSessionGuard(), createTenantGuard()]
}

/** 文件上传守卫：file:manage 会话权限 + 上传专用 IP 配额 */
export function fileUploadGuards(): readonly HttpGuard<ServiceScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createUploadRateGuard(),
        createSessionGuard(),
        createTenantGuard(),
    ]
}

export function publicGuards(): readonly HttpGuard<ServiceScope>[] {
    return [createCidrGuard(), createJsonGuard(), createRateGuard('public'), createTenantGuard()]
}

export function handleRoute(
    scope: ServiceScope,
    action: string,
    run: () => Promise<DispatchResult<ServicePayload>>,
): Promise<DispatchResult<ServicePayload>> {
    scope.action = action
    return run()
}

export const serviceNormalizer = createEnvelopeNormalizer<ServicePayload, ServiceScope>({
    mapError: (error, scope): NormalizedFailure<ServicePayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<ServicePayload> => normalizeRouteError(error, scope),
})

export const SERVICE_PATHS = {
    fileList: '/file/list',
    fileGet: '/file/get',
    fileDelete: '/file/delete',
    fileRecord: '/file/record',
    fileUploadToken: '/file/upload-token',
    fileSignedUrl: '/file/signed-url',
    fileUsage: '/file/usage',
    fileModules: '/file/modules',
    fileUploadPolicy: '/file/upload-policy',
    fileModuleUpsert: '/admin/file-module/upsert',
    fileModuleDelete: '/admin/file-module/delete',
    fileModuleAdminList: '/admin/file-module/list',
    fileModuleSync: '/admin/file-module/sync',
} as const
