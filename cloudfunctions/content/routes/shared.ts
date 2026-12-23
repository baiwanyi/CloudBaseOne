/**
 * 路由公共构造：内容函数统一的路由定义类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：公开面仅限流与租户解析；管理面固定为「来源 → JSON → IP 限流 → 会话权限 → 身份限流 → 租户」。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import { ContentEndpoint } from '@packages/contracts'
import type { SessionAuthStore } from '../lib/session-auth'
import type { RouteDefinition } from 'cloudfunctionone/runtime/core'
import type { DispatchResult, HttpGuard } from 'cloudfunctionone/runtime/middleware'
import { normalizeRouteError, okResult, type ContentPayload } from '../lib/response'
import {
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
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
    adminMediaList: ContentEndpoint.ADMIN_MEDIA_LIST,
    adminMediaGet: ContentEndpoint.ADMIN_MEDIA_GET,
    adminMediaRegister: ContentEndpoint.ADMIN_MEDIA_REGISTER,
    adminMediaUpdate: ContentEndpoint.ADMIN_MEDIA_UPDATE,
    adminMediaDelete: ContentEndpoint.ADMIN_MEDIA_DELETE,
    publicMenus: ContentEndpoint.PUBLIC_MENUS,
    adminMenus: ContentEndpoint.ADMIN_MENUS,
    adminMenuUpsert: ContentEndpoint.ADMIN_MENU_UPSERT,
    adminMenuDelete: ContentEndpoint.ADMIN_MENU_DELETE,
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
    adminMediaList: '/admin/media/list',
    adminMediaGet: '/admin/media/get',
    adminMediaRegister: '/admin/media/register',
    adminMediaUpdate: '/admin/media/update',
    adminMediaDelete: '/admin/media/delete',
    publicMenus: '/public/menus',
    adminMenus: '/admin/menus',
    adminMenuUpsert: '/admin/menu/upsert',
    adminMenuDelete: '/admin/menu/delete',
} as const

export { okResult }
