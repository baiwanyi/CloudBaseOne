/**
 * 公开文档 GET 路由：以 JSON 返回已发布公开文档列表、详情与评论预留结果。
 * 复用约定：查询参数经 zod 校验，守卫与 V4 响应包络复用 routes/shared，数据经 ContentRpc 读取。
 * 关键约束：仅返回 status=published 且 visibility=public 的内容；评论接口暂返回空列表。
 */
import { z } from 'zod'
import { POST_TYPE_KEY_PATTERN } from '@packages/contracts'
import { handleRoute, okResult, publicGuards, type ContentRoute } from './shared'
import type { ContentRpc } from '../lib/rpc'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { assertPostTypeRegistered, loadPostTypeRegistry } from '../lib/post-type-registry'
import { ContentRequestError, CONTENT_MESSAGES, type ContentPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const postsQuerySchema = z.object({
    postType: z.string().regex(new RegExp(POST_TYPE_KEY_PATTERN), '内容类型格式不合法').default('post'),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    offset: z.coerce.number().int().min(0).default(0),
})
const postDetailQuerySchema = z.object({
    postType: z.string().regex(new RegExp(POST_TYPE_KEY_PATTERN), '内容类型格式不合法').default('post'),
})

const ACTION_POSTS_LIST = 'posts/list'
const ACTION_POST_DETAIL = 'posts/detail'
const ACTION_POST_COMMENTS = 'posts/comments'

function parseQuery<TSchema extends z.ZodType>(schema: TSchema, query: Record<string, string>): z.infer<TSchema> {
    const result = schema.safeParse(query)
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new ContentRequestError(
        400,
        'PARAMS_INVALID',
        field.length > 0 ? `查询参数 ${field} 不合法` : '查询参数不合法',
    )
}

export function createPublicPostRoutes(rpc: ContentRpc): readonly ContentRoute[] {
    const guards = publicGuards()
    return [
        {
            method: 'GET',
            path: '/posts',
            guards,
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ACTION_POSTS_LIST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { postType, limit, offset } = parseQuery(postsQuerySchema, ctx.request.query)
                    assertPostTypeRegistered(await loadPostTypeRegistry(rpc, tenantId), postType)
                    const items = await rpc.publicList(tenantId, postType, limit, offset)
                    return okResult(ctx.scope, { items }, ACTION_POSTS_LIST)
                }),
        },
        {
            method: 'GET',
            path: '/post/:publicId',
            guards,
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ACTION_POST_DETAIL, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { postType } = parseQuery(postDetailQuerySchema, ctx.request.query)
                    assertPostTypeRegistered(await loadPostTypeRegistry(rpc, tenantId), postType)
                    const item = await rpc.publicDetail(tenantId, postType, ctx.params['publicId'] ?? '')
                    if (item === null) throw new ContentRequestError(404, 'NOT_FOUND', CONTENT_MESSAGES.notFound)
                    return okResult(ctx.scope, { item }, ACTION_POST_DETAIL)
                }),
        },
        {
            method: 'GET',
            path: '/post/:publicId/comment',
            guards,
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ACTION_POST_COMMENTS, async () => {
                    requireTenant(ctx.scope)
                    return okResult(ctx.scope, { items: [] }, ACTION_POST_COMMENTS)
                }),
        },
    ]
}
