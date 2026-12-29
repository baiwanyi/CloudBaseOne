/**
 * 登录轮播路由：读取「客户故事」分类下已发布公开文章。
 * 复用约定：入参经 zod 校验，数据经 ContentRpc 访问 PG，返回 PublicPostItem 白名单字段。
 * 关键约束：公开端点无需认证，仅返回已发布且公开的文章；不提供轮播展示元数据写入。
 */
import { z } from 'zod'
import { parseBody } from './fields'
import { CONTENT_ACTIONS, CONTENT_PATHS, handleRoute, okResult, publicGuards, type ContentRoute } from './shared'
import type { ContentPayload } from '../lib/response'
import type { ContentRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { requireTenant } from '../middleware'

const emptySchema = z.object({})

export function createCarouselRoutes(rpc: ContentRpc): readonly ContentRoute[] {
    return [
        {
            method: 'POST',
            path: CONTENT_PATHS.publicCarousel,
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.publicCarousel, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    parseBody(emptySchema, ctx.request)
                    const items = await rpc.carouselPublicList(tenantId)
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.publicCarousel)
                }),
        },
    ]
}
