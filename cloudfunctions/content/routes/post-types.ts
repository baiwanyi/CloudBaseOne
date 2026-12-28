/**
 * 内容类型注册路由：向管理端与公开端下发内置与运行时注册的 post_type 定义。
 * 复用约定：守卫与响应包装复用 routes/shared，注册表经 loadPostTypeRegistry 合并内置类型与 cbos.post_type。
 * 关键约束：管理端返回全量定义，公开端仅返回 isPublic 项；未注册或非公开类型不得下发。
 */
import { PermissionCode } from '@packages/contracts'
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
import type { ContentRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { loadPostTypeRegistry } from '../lib/post-type-registry'
import { requireTenant } from '../middleware'

export function createPostTypeRoutes(rpc: ContentRpc): readonly ContentRoute[] {
    return [
        {
            method: 'POST',
            path: CONTENT_PATHS.adminPostTypes,
            guards: adminGuards(PermissionCode.CONTENT_READ),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminPostTypes, async () => {
                    const registry = await loadPostTypeRegistry(rpc, requireTenant(ctx.scope))
                    const items = [...registry.values()]
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.adminPostTypes)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.publicPostTypes,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.publicPostTypes, async () => {
                    const registry = await loadPostTypeRegistry(rpc, requireTenant(ctx.scope))
                    const items = [...registry.values()]
                        .filter((item) => item.isPublic)
                        .map((item) => ({
                            key: item.key,
                            labels: item.labels,
                            isPublic: item.isPublic,
                            showUi: item.showUi,
                            supports: item.supports,
                            taxonomies: item.taxonomies,
                            capabilities: item.capabilities,
                        }))
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.publicPostTypes)
                }),
        },
    ]
}
