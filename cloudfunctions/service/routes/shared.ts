/**
 * 路由公共构造：服务函数统一的路由类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：通知读端点 notify:read、写端点 notify:update，文件管理端点 file:manage，公开签名端点匿名只读免会话。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import { createTerminalOrSessionGuard, readEnvString } from '@packages/fn'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { FilePermission } from '../../../modules/file/file.contracts'
import { NotifyPermission } from '../../../modules/notify/notify.contracts'
import { normalizeRouteError, type ServicePayload } from '../lib/response'
import {
    createCidrGuard,
    createInternalGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
    createUploadRateGuard,
    type ServiceScope,
} from '../middleware'

export type ServiceRoute = RouteDefinition<ServiceScope, ServicePayload>

export function readGuards(): readonly HttpGuard<ServiceScope>[] {
    return [
        createCidrGuard(), createJsonGuard(), createRateGuard('read'),
        createTerminalOrSessionGuard(
            readEnvString('TERMINAL_SESSION_KEY'),
            NotifyPermission.READ,
            createSessionGuard(NotifyPermission.READ),
        ),
        createTenantGuard(),
    ]
}

export function writeGuards(): readonly HttpGuard<ServiceScope>[] {
    return [
        createCidrGuard(), createJsonGuard(), createRateGuard('write'),
        createTerminalOrSessionGuard(
            readEnvString('TERMINAL_SESSION_KEY'),
            NotifyPermission.UPDATE,
            createSessionGuard(NotifyPermission.UPDATE),
        ),
        createTenantGuard(),
    ]
}

export function fileReadGuards(): readonly HttpGuard<ServiceScope>[] {
    return [createCidrGuard(), createJsonGuard(), createRateGuard('read'), createSessionGuard(FilePermission.MANAGE), createTenantGuard()]
}

export function fileWriteGuards(): readonly HttpGuard<ServiceScope>[] {
    return [createCidrGuard(), createJsonGuard(), createRateGuard('write'), createSessionGuard(FilePermission.MANAGE), createTenantGuard()]
}

/** 文件上传守卫：file:manage 会话权限 + 上传专用 IP 配额（100 次/分钟） */
export function fileUploadGuards(): readonly HttpGuard<ServiceScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createUploadRateGuard(),
        createSessionGuard(FilePermission.MANAGE),
        createTenantGuard(),
    ]
}

export function publicGuards(): readonly HttpGuard<ServiceScope>[] {
    return [createCidrGuard(), createJsonGuard(), createRateGuard('public'), createTenantGuard()]
}

/** 内部调用守卫：来源 → JSON → 限流 → 内部密钥 → 租户 */
export function internalGuards(): readonly HttpGuard<ServiceScope>[] {
    return [createCidrGuard(), createJsonGuard(), createRateGuard('internal'), createInternalGuard(), createTenantGuard()]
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
    templatesList: '/notify/templates/list',
    templatesUpsert: '/notify/templates/upsert',
    recordsList: '/notify/records/list',
    recordsRetry: '/notify/records/retry',
    recordsDispatch: '/notify/records/dispatch',
    internalNotifySend: '/internal/notify/send',
    fileList: '/file/list',
    fileGet: '/file/get',
    fileDelete: '/file/delete',
    fileRecord: '/file/record',
    fileUploadToken: '/file/upload-token',
    fileSignedUrl: '/file/signed-url',
    fileUsage: '/file/usage',
} as const
