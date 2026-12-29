/**
 * 路由公共构造：内容函数统一的路由定义类型、守卫组合与业务包装。
 * 复用约定：守卫经 middleware 出口取用，handler 只做字段解析、RPC 调用与响应组装。
 * 关键约束：公开面仅限流与租户解析；管理面固定为「来源 → JSON → IP 限流 → 会话权限 → 身份限流 → 租户」。
 */
import { createEnvelopeNormalizer, type NormalizedFailure } from 'cloudfunctionone/runtime/shared/error-normalizer'
import { ContentEndpoint } from '@packages/contracts'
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

export function adminGuards(permission: string): readonly HttpGuard<ContentScope>[] {
    return [
        createCidrGuard(),
        createJsonGuard(),
        createRateGuard('public'),
        createSessionGuard(permission),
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
    publicQuery: ContentEndpoint.PUBLIC_QUERY,
    adminList: ContentEndpoint.ADMIN_LIST,
    adminGet: ContentEndpoint.ADMIN_GET,
    adminUpsert: ContentEndpoint.ADMIN_UPSERT,
    adminDelete: ContentEndpoint.ADMIN_DELETE,
    adminPublish: ContentEndpoint.ADMIN_PUBLISH,
    adminTerms: ContentEndpoint.ADMIN_TERMS,
    adminTermUpsert: ContentEndpoint.ADMIN_TERM_UPSERT,
    adminTermDelete: ContentEndpoint.ADMIN_TERM_DELETE,
    publicMenus: ContentEndpoint.PUBLIC_MENUS,
    publicCarousel: ContentEndpoint.PUBLIC_CAROUSEL,
    adminCarouselList: ContentEndpoint.ADMIN_CAROUSEL_LIST,
    adminCarouselMeta: ContentEndpoint.ADMIN_CAROUSEL_META,
    adminCarouselReorder: ContentEndpoint.ADMIN_CAROUSEL_REORDER,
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
    publicQuery: '/public/query',
    adminList: '/admin/list',
    adminGet: '/admin/get',
    adminUpsert: '/admin/upsert',
    adminDelete: '/admin/delete',
    adminPublish: '/admin/publish',
    adminTerms: '/admin/terms',
    adminTermUpsert: '/admin/term/upsert',
    adminTermDelete: '/admin/term/delete',
    publicMenus: '/public/menus',
    publicCarousel: '/public/carousel',
    adminCarouselList: '/admin/carousel/list',
    adminCarouselMeta: '/admin/carousel/meta',
    adminCarouselReorder: '/admin/carousel/reorder',
    adminMenus: '/admin/menus',
    adminMenuUpsert: '/admin/menu/upsert',
    adminMenuDelete: '/admin/menu/delete',
    adminPostTypes: '/admin/post-types',
    publicPostTypes: '/public/post-types',
} as const

export { okResult }
