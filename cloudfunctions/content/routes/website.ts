/**
 * 官网公开路由：读取站点内容、套餐、帮助文章、档位广告与提交联系表单。
 * 复用约定：字段经 zod 校验，经 CloudBaseApp RdbService 以 GATEWAY 模式调用 PG 函数；
 * 公开面仅 publicGuards 限流与租户解析，不校验会话。
 * 关键约束：联系表单由服务端按 ipHash 分级限流并脱敏手机号，不接受客户端传入租户或身份。
 */
import { parseJsonObject, sha256Hex, type DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { z } from 'zod'
import { ContentEndpoint } from '@packages/contracts'
import { handleRoute, publicGuards, type ContentRoute } from './shared'
import type { ContentFunctionConfig } from '../lib/config'
import { ContentRequestError, okResult, type ContentPayload } from '../lib/response'

export interface WebsiteRpc {
    siteContent(pageKey: string): Promise<unknown>
    pricingPlans(): Promise<unknown>
    helpArticles(category: string | null): Promise<unknown>
    helpArticle(slug: string): Promise<unknown>
    contactSubmit(input: Record<string, unknown>): Promise<unknown>
    adSlots(tier: string): Promise<unknown>
}

const WRITE_STATUS: Readonly<Record<string, number>> = {
    VALIDATION: 400,
    CONTENT_BLOCKED: 422,
    RATE_LIMITED: 429,
}

/** 构造官网公开 RPC 实现 */
export function createWebsiteRpc(config: ContentFunctionConfig): WebsiteRpc {
    let cachedRdb: RdbService | null = null
    const getRdb = (): RdbService => {
        if (cachedRdb === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                accessKey: config.apiKey,
                endPointMode: 'GATEWAY',
            })
            cachedRdb = new RdbService(app)
        }
        return cachedRdb
    }
    const call = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
        const response = await getRdb().rpc<unknown>(fn, args)
        if (response.error !== null) {
            const message = response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`
            throw new Error(message)
        }
        return response.data
    }
    const read = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
        const value = await call(fn, args)
        if (value === null || value === undefined) throw new Error(`RPC ${fn} 返回空结果`)
        return value
    }
    const write = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
        const value = await call(fn, args)
        if (typeof value !== 'object' || value === null || !('ok' in value)) {
            throw new Error(`RPC ${fn} 返回结构异常`)
        }
        const record = value as { ok: boolean; code?: string; message?: string; data?: unknown }
        if (!record.ok) {
            const code = record.code && record.code.length > 0 ? record.code : 'VALIDATION'
            throw new ContentRequestError(WRITE_STATUS[code] ?? 400, code, record.message ?? '操作失败')
        }
        return record.data
    }
    return {
        siteContent: (pageKey) => read('site_content_get', { p_page_key: pageKey }),
        pricingPlans: () => read('pricing_plan_list', {}),
        helpArticles: (category) => read('help_article_list', { p_category: category }),
        helpArticle: (slug) => read('help_article_get', { p_slug: slug }),
        contactSubmit: (input) => write('contact_submit', { p_payload: input }),
        adSlots: (tier) => read('ad_slots_list', { p_tier: tier }),
    }
}

const pageKeySchema = z.object({ pageKey: z.enum(['HOME', 'PRODUCT', 'PRICING', 'HELP', 'CONTACT', 'TENANT']) })
const helpListSchema = z.object({ category: z.string().trim().max(32).nullable().optional() })
const helpGetSchema = z.object({ slug: z.string().trim().regex(/^[a-z0-9-]{3,64}$/u) })
const tierSchema = z.object({ tier: z.string().trim().max(32).optional() })
const contactSubmitSchema = z.object({
    name: z.string().trim().min(1).max(64),
    phone: z.string().trim().regex(/^[0-9+\- ]{5,32}$/u).nullable().optional(),
    email: z.string().trim().max(128).nullable().optional(),
    content: z.string().trim().min(1).max(2000),
})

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

export function createWebsiteRoutes(rpc: WebsiteRpc): readonly ContentRoute[] {
    return [
        {
            method: 'POST',
            path: '/public/site/content',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.PUBLIC_SITE_CONTENT, async () => {
                    const { pageKey } = parseBody(pageKeySchema, ctx.request)
                    const data = await rpc.siteContent(pageKey)
                    return okResult(ctx.scope, data, ContentEndpoint.PUBLIC_SITE_CONTENT)
                }),
        },
        {
            method: 'POST',
            path: '/public/pricing/plans',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.PUBLIC_PRICING_PLANS, async () => {
                    const data = await rpc.pricingPlans()
                    return okResult(ctx.scope, data, ContentEndpoint.PUBLIC_PRICING_PLANS)
                }),
        },
        {
            method: 'POST',
            path: '/public/help/articles',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.PUBLIC_HELP_ARTICLES, async () => {
                    const { category } = parseBody(helpListSchema, ctx.request)
                    const data = await rpc.helpArticles(category ?? null)
                    return okResult(ctx.scope, data, ContentEndpoint.PUBLIC_HELP_ARTICLES)
                }),
        },
        {
            method: 'POST',
            path: '/public/help/article',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.PUBLIC_HELP_ARTICLE, async () => {
                    const { slug } = parseBody(helpGetSchema, ctx.request)
                    const data = await rpc.helpArticle(slug)
                    return okResult(ctx.scope, data, ContentEndpoint.PUBLIC_HELP_ARTICLE)
                }),
        },
        {
            method: 'POST',
            path: '/public/contact/submit',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.PUBLIC_CONTACT_SUBMIT, async () => {
                    const input = parseBody(contactSubmitSchema, ctx.request)
                    const ipHash = sha256Hex(`${ctx.scope.clientIp ?? 'unknown'}:website-contact`).slice(0, 32)
                    const data = await rpc.contactSubmit({ ...input, ipHash })
                    return okResult(ctx.scope, data, ContentEndpoint.PUBLIC_CONTACT_SUBMIT)
                }),
        },
        {
            method: 'POST',
            path: '/public/ads',
            guards: publicGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, ContentEndpoint.PUBLIC_ADS, async () => {
                    const { tier } = parseBody(tierSchema, ctx.request)
                    const data = await rpc.adSlots(tier ?? 'FREE')
                    return okResult(ctx.scope, data, ContentEndpoint.PUBLIC_ADS)
                }),
        },
    ]
}
