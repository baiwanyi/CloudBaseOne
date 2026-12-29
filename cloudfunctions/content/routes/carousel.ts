/**
 * 登录轮播路由：读取「客户故事」分类文章与维护轮播展示元数据、排序。
 * 复用约定：入参经 zod 校验，数据经 ContentRpc 访问 PG，公开面仅可读取已发布文章。
 * 关键约束：管理写操作要求 content:update 权限；链接协议与分类归属由 RPC 二次校验。
 */
import { z } from 'zod'
import { PermissionCode } from '@packages/contracts'
import { parseBody } from './fields'
import { CONTENT_ACTIONS, CONTENT_PATHS, adminGuards, handleRoute, okResult, publicGuards, type ContentRoute } from './shared'
import type { ContentRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, type ContentPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const IMAGE_URL_PATTERN = /^https?:\/\/\S+$/u
const LINK_URL_PATTERN = /^(?:https?:\/\/\S+|\/[^/]\S*)$/u

const emptySchema = z.object({})
const carouselMetaSchema = z.object({
    postId: z.number().int().positive(),
    imageUrl: z.string().trim().min(1).max(1024).regex(IMAGE_URL_PATTERN, '轮播图片地址必须为 http/https'),
    imageFileId: z.number().int().positive().nullish(),
    linkUrl: z.string().trim().max(1024).refine(
        (value) => value === '' || LINK_URL_PATTERN.test(value),
        '跳转链接仅支持站内路径或 http/https',
    ),
    linkLabel: z.string().trim().max(64).default('查看案例'),
    badge: z.string().trim().max(64).default('客户故事'),
    emphasisText: z.string().trim().max(128).default(''),
    authorName: z.string().trim().max(128).default(''),
    authorAvatarUrl: z.string().trim().max(1024).refine(
        (value) => value === '' || IMAGE_URL_PATTERN.test(value),
        '作者头像地址必须为 http/https',
    ),
    sortOrder: z.number().int().optional(),
})
const carouselReorderSchema = z.object({
    ids: z.array(z.number().int().positive()).max(100),
})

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
        {
            method: 'POST',
            path: CONTENT_PATHS.adminCarouselList,
            guards: adminGuards(PermissionCode.CONTENT_READ),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminCarouselList, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    parseBody(emptySchema, ctx.request)
                    const items = await rpc.carouselAdminList(tenantId)
                    return okResult(ctx.scope, { items }, CONTENT_ACTIONS.adminCarouselList)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminCarouselMeta,
            guards: adminGuards(PermissionCode.CONTENT_UPDATE),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminCarouselMeta, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(carouselMetaSchema, ctx.request)
                    const isUpdated = await rpc.carouselMetaUpsert(tenantId, input)
                    if (!isUpdated) {
                        throw new ContentRequestError(400, 'CAROUSEL_INVALID', '轮播数据校验失败')
                    }
                    return okResult(ctx.scope, { id: input.postId }, CONTENT_ACTIONS.adminCarouselMeta)
                }),
        },
        {
            method: 'POST',
            path: CONTENT_PATHS.adminCarouselReorder,
            guards: adminGuards(PermissionCode.CONTENT_UPDATE),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, CONTENT_ACTIONS.adminCarouselReorder, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(carouselReorderSchema, ctx.request)
                    const isUpdated = await rpc.carouselReorder(tenantId, input.ids)
                    if (!isUpdated) {
                        throw new ContentRequestError(400, 'CAROUSEL_INVALID', '轮播数据校验失败')
                    }
                    return okResult(ctx.scope, { ids: input.ids }, CONTENT_ACTIONS.adminCarouselReorder)
                }),
        },
    ]
}
