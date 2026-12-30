/**
 * 菜单管理路由：读取数据库菜单项。
 * 复用约定：菜单数据经 RPC 访问 posts/postmeta，会话权限由守卫统一校验。
 * 关键约束：仅提供管理面只读列表；菜单显示状态由内容发布状态控制。
 */
import { PermissionCode } from '@packages/contracts'
import { CONTENT_ACTIONS, CONTENT_PATHS, adminGuards, handleRoute, okResult, type ContentRoute } from './shared'
import type { ContentPayload } from '../lib/response'
import type { ContentRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { requireTenant } from '../middleware'

export function createMenuRoutes(rpc: ContentRpc): readonly ContentRoute[] {
    return [
        {
            method: 'POST',
            path: CONTENT_PATHS.adminMenus,
            guards: adminGuards(PermissionCode.CONTENT_READ),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminMenus, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const items = await rpc.menuAdminList(tenantId)
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.adminMenus)
                }),
        },
    ]
}
