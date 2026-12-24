/**
 * 路由公共构造：内容函数统一的路由定义类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：公开面仅限流与租户解析；管理面固定为「来源 → JSON → IP 限流 → 会话权限 → 身份限流 → 租户」。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import { ContentEndpoint, PermissionCode } from '@packages/contracts'
import type { SessionAuthStore } from '../lib/session-auth'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { normalizeRouteError, okResult, type ContentPayload } from '../lib/response'
import {
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createUploadRateGuard,
    createTenantGuard,
    type ContentScope,
} from '../middleware'

export type ContentRoute = RouteDefinition<ContentScope, ContentPayload>

export function publicGuards(): readonly HttpGuard<ContentScope>[] {
    return [createRateGuard('public'), createTenantGuard()]
}

export function adminGuards(store: SessionAuthStore, permission: string): readonly HttpGuard<ContentScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('public'),
        createSessionGuard(permission, store),
        createRateGuard('admin'),
        createTenantGuard(),
    ]
}

/** 媒体写端点守卫：会话权限 + 上传专属配额 */
export function mediaWriteGuards(store: SessionAuthStore): readonly HttpGuard<ContentScope>[] {
    return [...adminGuards(store, PermissionCode.CONTENT_UPDATE), createUploadRateGuard()]
}

export function handleRoute(
    scope: ContentScope,
    action: string,
    run: () => Promise<DispatchResult<ContentPayload>>,
): Promise<DispatchResult<ContentPayload>> {
    scope.action = action
    return run()
}

export const contentNormalizer = createEnvelopeNormalizer<ContentPayload, ContentScope>({
    mapError: (error, scope): NormalizedFailure<ContentPayload> => normalizeRouteError(error, scope),
    fallback: (error, scope): NormalizedFailure<ContentPayload> => normalizeRouteError(error, scope),
})

export const CONTENT_ACTIONS = {
    publicList: ContentEndpoint.PUBLIC_LIST,
    publicDetail: ContentEndpoint.PUBLIC_DETAIL,
    publicTerms: ContentEndpoint.PUBLIC_TERMS,
    adminList: ContentEndpoint.ADMIN_LIST,
    adminGet: ContentEndpoint.ADMIN_GET,
    adminUpsert: ContentEndpoint.ADMIN_UPSERT,
    adminDelete: ContentEndpoint.ADMIN_DELETE,
    adminPublish: ContentEndpoint.ADMIN_PUBLISH,
    adminTerms: ContentEndpoint.ADMIN_TERMS,
    adminTermUpsert: ContentEndpoint.ADMIN_TERM_UPSERT,
    adminTermDelete: ContentEndpoint.ADMIN_TERM_DELETE,
    adminMediaList: ContentEndpoint.ADMIN_MEDIA_LIST,
    adminMediaGet: ContentEndpoint.ADMIN_MEDIA_GET,
    adminMediaPresign: ContentEndpoint.ADMIN_MEDIA_PRESIGN,
    adminMediaConfirm: ContentEndpoint.ADMIN_MEDIA_CONFIRM,
    adminMediaSign: ContentEndpoint.ADMIN_MEDIA_SIGN,
    adminMediaRelations: ContentEndpoint.ADMIN_MEDIA_RELATIONS,
    adminMediaUpdate: ContentEndpoint.ADMIN_MEDIA_UPDATE,
    adminMediaDelete: ContentEndpoint.ADMIN_MEDIA_DELETE,
    publicMenus: ContentEndpoint.PUBLIC_MENUS,
    adminMenus: ContentEndpoint.ADMIN_MENUS,
    adminMenuUpsert: ContentEndpoint.ADMIN_MENU_UPSERT,
    adminMenuDelete: ContentEndpoint.ADMIN_MENU_DELETE,
    adminPostTypes: ContentEndpoint.ADMIN_POST_TYPES,
    publicPostTypes: ContentEndpoint.PUBLIC_POST_TYPES,
} as const

/** 函数内路由路径：与 contentNormalizer 的 pathPrefix=/content 拼接后对应契约端点 */
export const CONTENT_PATHS = {
    publicList: '/public/list',
    publicDetail: '/public/detail',
    publicTerms: '/public/terms',
    adminList: '/admin/list',
    adminGet: '/admin/get',
    adminUpsert: '/admin/upsert',
    adminDelete: '/admin/delete',
    adminPublish: '/admin/publish',
    adminTerms: '/admin/terms',
    adminTermUpsert: '/admin/term/upsert',
    adminTermDelete: '/admin/term/delete',
    adminMediaList: '/admin/media/list',
    adminMediaGet: '/admin/media/get',
    adminMediaPresign: '/admin/media/presign',
    adminMediaConfirm: '/admin/media/confirm',
    adminMediaSign: '/admin/media/sign',
    adminMediaRelations: '/admin/media/relations',
    adminMediaUpdate: '/admin/media/update',
    adminMediaDelete: '/admin/media/delete',
    publicMenus: '/public/menus',
    adminMenus: '/admin/menus',
    adminMenuUpsert: '/admin/menu/upsert',
    adminMenuDelete: '/admin/menu/delete',
    adminPostTypes: '/admin/post-types',
    publicPostTypes: '/public/post-types',
} as const

export { okResult }
