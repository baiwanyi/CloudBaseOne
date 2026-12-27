/**
 * 小程序静态内容公开路由：售后模板与 page_key 静态页的受信任节点白名单 AST 读取。
 * 复用约定：入参经 zod 校验，正文经 lib/ast 编译后下发，公开面仅 publicGuards 限流与租户解析。
 * 关键约束：不回显原始 HTML 与非法外链；节点白名单供小程序 rich-text 受控渲染，不使用 DOMPurify。
 */
import { parseJsonObject, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { z } from 'zod'
import { handleRoute, publicGuards, type ContentRoute } from './shared'
import type { MiniprogramContentRpc } from '../lib/miniprogram-content-rpc'
import { compileMarkdownAst } from '../lib/ast'
import { ContentRequestError, okResult, type ContentPayload } from '../lib/response'
import { requireTenant } from '../middleware'

const templateSchema = z.object({ spuId: z.number().int().positive() })
const pageSchema = z.object({ pageKey: z.string().trim().regex(/^[a-z0-9_-]{1,64}$/u, '页面标识不合法') })

export const MINIPROGRAM_CONTENT_PATHS = {
    aftersaleTemplateGet: '/public/aftersale-template/get',
    pageGet: '/public/page/get',
} as const

function parseBody<TSchema extends z.ZodType>(
    schema: TSchema,
    request: { readonly rawBody: string },
): z.infer<TSchema> {
    const result = schema.safeParse(parseJsonObject(request.rawBody))
    if (result.success) return result.data
    const issue = result.error.issues[0]
    const field = issue?.path.join('.') ?? ''
    throw new ContentRequestError(400, 'PARAMS_INVALID', field.length > 0 ? `请求字段 ${field} 不合法` : '请求参数不合法')
}

export function createMiniprogramContentRoutes(rpc: MiniprogramContentRpc): readonly ContentRoute[] {
    const guards = publicGuards()
    return [
        {
            method: 'POST',
            path: MINIPROGRAM_CONTENT_PATHS.aftersaleTemplateGet,
            guards,
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, 'public.aftersaleTemplate.get', async () => {
                    const { spuId } = parseBody(templateSchema, ctx.request)
                    const source = await rpc.source(requireTenant(ctx.scope), 'aftersale_template', String(spuId))
                    if (source === null) throw new ContentRequestError(404, 'CONTENT_NOT_FOUND', '售后模板不存在')
                    return okResult(ctx.scope, {
                        title: source.title,
                        nodes: compileMarkdownAst(source.content),
                        version: source.version,
                    }, 'public.aftersaleTemplate.get')
                }),
        },
        {
            method: 'POST',
            path: MINIPROGRAM_CONTENT_PATHS.pageGet,
            guards,
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, 'public.page.get', async () => {
                    const { pageKey } = parseBody(pageSchema, ctx.request)
                    const source = await rpc.source(requireTenant(ctx.scope), 'page', pageKey)
                    if (source === null) throw new ContentRequestError(404, 'CONTENT_NOT_FOUND', '静态页不存在')
                    return okResult(ctx.scope, {
                        title: source.title,
                        nodes: compileMarkdownAst(source.content),
                        version: source.version,
                    }, 'public.page.get')
                }),
        },
    ]
}
