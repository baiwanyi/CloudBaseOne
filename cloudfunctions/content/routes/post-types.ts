/**
 * 内容类型注册路由：向管理端与公开端下发已注册的 post_type 定义。
 * 复用约定：守卫与响应包装复用 routes/shared，注册表取自 @packages/register/post-types。
 * 关键约束：管理端返回全量定义，公开端仅返回 isPublic 项；未注册或非公开类型不得下发。
 */
import { PermissionCode } from '@packages/contracts'
import { POST_TYPE_REGISTRY } from '@packages/register/post-types'
import {
    CONTENT_ACTIONS,
    CONTENT_PATHS,
    adminGuards,
    handleRoute,
    okResult,
    publicGuards,
    type ContentRoute,
} from './shared'
import type { ContentPayload } from '../lib/response'
import type { SessionAuthStore } from '../lib/session-auth'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'

export function createPostTypeRoutes(store: SessionAuthStore): readonly ContentRoute[] {
    return [
        {
            method: 'POST',
            path: CONTENT_PATHS.adminPostTypes,
            guards: adminGuards(store, PermissionCode.CONTENT_READ),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminPostTypes, async () => {
                    const items = [...POST_TYPE_REGISTRY.values()]
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.adminPostTypes)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.publicPostTypes,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.publicPostTypes, async () => {
                    const items = [...POST_TYPE_REGISTRY.values()].filter((item) => item.isPublic)
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.publicPostTypes)
                }),
        },
    ]
}
