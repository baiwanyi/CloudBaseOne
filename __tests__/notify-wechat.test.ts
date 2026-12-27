/**
 * 通知订阅消息测试：覆盖微信发送器 token 缓存/重试/错误归一、模板数据提取、派发与内部发送流程。
 * 复用约定：注入内存 RPC 桩与 fetcher 桩，不连接数据库与微信接口；路由处理器以内存作用域驱动。
 * 关键约束：订阅消息成功才标 SENT；用户拒收/模板缺失/通道未配置标 FAILED 并写归一原因；内部发送幂等不重复发送。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { ServiceRpc } from '../cloudfunctions/service/lib/rpc'
import type { ServiceStorage } from '../cloudfunctions/service/lib/storage'
import type { NotificationRecordItem, NotifyTemplateItem } from '../cloudfunctions/service/notify.contracts'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { dispatchPendingRecords, sendInternalNotification } from '../cloudfunctions/service/lib/dispatch'
import {
    buildSubscribeMessageData,
    createWechatSubscriptionSender,
    extractSubscribePage,
    type SubscriptionMessage,
    type SubscriptionSender,
} from '../cloudfunctions/service/lib/wechat-subscribe'
import { createServiceScope } from '../cloudfunctions/service/middleware/context'
import { buildRoutes } from '../cloudfunctions/service/routes'
import { SERVICE_PATHS } from '../cloudfunctions/service/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000
const CREDENTIALS = { appId: 'wx-app', appSecret: 'wx-secret' }
const BASE_MESSAGE: SubscriptionMessage = {
    openId: 'openid-1',
    templateId: 'tmpl-1',
    page: 'pages/order/detail?id=1',
    data: { thing1: { value: '订单' } },
}

function jsonResponse(body: unknown): Response {
    return new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
}

function makeRecord(overrides: Partial<NotificationRecordItem> = {}): NotificationRecordItem {
    return {
        id: 1,
        bizKey: 'biz-1',
        templateKey: 'tpl',
        recipient: 'openid-1',
        payload: {},
        status: 'PENDING',
        retryCount: 0,
        lastError: null,
        sentAt: null,
        createdAt: '2026-12-26T00:00:00Z',
        updatedAt: '2026-12-26T00:00:00Z',
        ...overrides,
    }
}

function makeTemplate(overrides: Partial<NotifyTemplateItem> = {}): NotifyTemplateItem {
    return {
        id: 1,
        templateKey: 'tpl',
        title: '模板',
        channel: 'SUBSCRIBE',
        providerTemplateId: 'wx-tmpl',
        content: '',
        enabled: true,
        version: 1,
        createdAt: '2026-12-26T00:00:00Z',
        updatedAt: '2026-12-26T00:00:00Z',
        ...overrides,
    }
}

function makeCtx(rawBody: string): RouteContext<ReturnType<typeof createServiceScope>> {
    const scope = createServiceScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/internal/notify/send',
        path: '/internal/notify/send',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
    return { request, scope, params: {} }
}

describe('微信订阅消息发送器', () => {
    it('缓存 access_token 并复用，send 请求携带 touser/template_id/page/data', async () => {
        const calls: { readonly url: string; readonly init?: RequestInit }[] = []
        const fetcher = async (url: string, init?: RequestInit): Promise<Response> => {
            calls.push({ url, ...(init === undefined ? {} : { init }) })
            if (url.includes('/cgi-bin/token')) return jsonResponse({ access_token: 'token-1', expires_in: 7200 })
            return jsonResponse({ errcode: 0, errmsg: 'ok' })
        }
        const sender = createWechatSubscriptionSender(CREDENTIALS, fetcher)
        await expect(sender.send(BASE_MESSAGE)).resolves.toEqual({ ok: true, reason: null })
        await expect(sender.send({ ...BASE_MESSAGE, openId: 'openid-2' })).resolves.toEqual({
            ok: true,
            reason: null,
        })
        const tokenCalls = calls.filter((call) => call.url.includes('/cgi-bin/token'))
        const sendCalls = calls.filter((call) => call.url.includes('/subscribe/send'))
        expect(tokenCalls).toHaveLength(1)
        expect(sendCalls).toHaveLength(2)
        expect(tokenCalls[0]?.url).toContain('grant_type=client_credential')
        expect(tokenCalls[0]?.url).toContain('appid=wx-app')
        expect(tokenCalls[0]?.url).toContain('secret=wx-secret')
        expect(sendCalls[0]?.url).toContain('access_token=token-1')
        expect(JSON.parse(String(sendCalls[0]?.init?.body))).toEqual({
            touser: 'openid-1',
            template_id: 'tmpl-1',
            page: 'pages/order/detail?id=1',
            data: { thing1: { value: '订单' } },
        })
    })

    it('access_token 失效（40001）时清缓存重取并重试一次', async () => {
        const calls: string[] = []
        let sendCount = 0
        const fetcher = async (url: string): Promise<Response> => {
            calls.push(url)
            if (url.includes('/cgi-bin/token')) {
                const tokenCalls = calls.filter((item) => item.includes('/cgi-bin/token')).length
                return jsonResponse({ access_token: tokenCalls === 1 ? 'token-old' : 'token-new', expires_in: 7200 })
            }
            sendCount += 1
            if (sendCount === 1) return jsonResponse({ errcode: 40001, errmsg: 'invalid credential' })
            return jsonResponse({ errcode: 0, errmsg: 'ok' })
        }
        const sender = createWechatSubscriptionSender(CREDENTIALS, fetcher)
        await expect(sender.send({ ...BASE_MESSAGE, page: null })).resolves.toEqual({ ok: true, reason: null })
        expect(calls.filter((url) => url.includes('/cgi-bin/token'))).toHaveLength(2)
        const sendCalls = calls.filter((url) => url.includes('/subscribe/send'))
        expect(sendCalls).toHaveLength(2)
        expect(sendCalls[1]).toContain('access_token=token-new')
    })

    it('用户拒收、接口错误、凭证失败、超时与网络失败均归一为失败原因', async () => {
        const refuse = createWechatSubscriptionSender(CREDENTIALS, async (url) =>
            url.includes('/token') ? jsonResponse({ access_token: 't', expires_in: 7200 }) : jsonResponse({ errcode: 43101, errmsg: 'refuse' }),
        )
        expect(await refuse.send(BASE_MESSAGE)).toEqual({ ok: false, reason: '用户未订阅或已拒收消息' })

        const apiError = createWechatSubscriptionSender(CREDENTIALS, async (url) =>
            url.includes('/token') ? jsonResponse({ access_token: 't', expires_in: 7200 }) : jsonResponse({ errcode: 43109, errmsg: 'bad template' }),
        )
        const apiResult = await apiError.send(BASE_MESSAGE)
        expect(apiResult.ok).toBe(false)
        expect(apiResult.reason).toContain('43109')

        const tokenFailed = createWechatSubscriptionSender(CREDENTIALS, async () =>
            jsonResponse({ errcode: 40013, errmsg: 'invalid appid' }),
        )
        const tokenResult = await tokenFailed.send(BASE_MESSAGE)
        expect(tokenResult.ok).toBe(false)
        expect(tokenResult.reason).toContain('微信凭证获取失败')
        expect(tokenResult.reason).toContain('40013')

        const aborted = createWechatSubscriptionSender(CREDENTIALS, async () => {
            const error = new Error('aborted')
            error.name = 'AbortError'
            throw error
        })
        expect(await aborted.send(BASE_MESSAGE)).toEqual({ ok: false, reason: '订阅消息通道请求超时' })

        const offline = createWechatSubscriptionSender(CREDENTIALS, async () => {
            throw new Error('ECONNREFUSED')
        })
        expect(await offline.send(BASE_MESSAGE)).toEqual({ ok: false, reason: '订阅消息通道请求失败' })
    })
})

describe('订阅消息载荷转换与派发', () => {
    it('优先使用 payload.data，否则取顶层标量并忽略 page/data，超长值截断', () => {
        expect(
            buildSubscribeMessageData({
                data: { thing1: '订单', amount5: { value: '10.00' }, bad: { x: 1 } },
                page: 'pages/a',
            }),
        ).toEqual({ thing1: { value: '订单' }, amount5: { value: '10.00' } })
        expect(
            buildSubscribeMessageData({ thing1: 'a', number2: 3, flag: true, nested: { value: 'v' }, page: 'pages/x', data: 'ignored' }),
        ).toEqual({ thing1: { value: 'a' }, number2: { value: '3' }, flag: { value: 'true' }, nested: { value: 'v' } })
        expect(buildSubscribeMessageData({ note: 'x'.repeat(600) }).note?.value).toHaveLength(500)

        expect(extractSubscribePage({ page: 'pages/order/detail?id=1' })).toBe('pages/order/detail?id=1')
        expect(extractSubscribePage({ page: 'has space' })).toBeNull()
        expect(extractSubscribePage({ page: '' })).toBeNull()
        expect(extractSubscribePage({ page: 'p'.repeat(257) })).toBeNull()
        expect(extractSubscribePage({ page: 123 })).toBeNull()
        expect(extractSubscribePage({})).toBeNull()
    })

    it('派发器按模板渠道发送：站内通知标 SENT，订阅成功标 SENT，拒收与缺模板 ID 标 FAILED', async () => {
        const sent: SubscriptionMessage[] = []
        const sender: SubscriptionSender = {
            send: async (message) => {
                sent.push(message)
                if (message.openId === 'refuse') return { ok: false, reason: '用户未订阅或已拒收消息' }
                return { ok: true, reason: null }
            },
        }
        const marks: Array<{ id: number; status: string; error: string | null }> = []
        const rpc = {} as ServiceRpc
        rpc.recordList = async () => ({
            items: [
                makeRecord({ id: 1, templateKey: 'in_app' }),
                makeRecord({
                    id: 2,
                    templateKey: 'sub',
                    recipient: 'openid-2',
                    payload: { thing1: '订单', page: 'pages/order/detail?id=1' },
                }),
                makeRecord({ id: 3, templateKey: 'sub2', recipient: 'refuse' }),
                makeRecord({ id: 4, templateKey: 'sub_none' }),
            ],
            total: 4,
            page: 1,
            pageSize: 10,
        })
        rpc.templateList = async () => ({
            items: [
                makeTemplate({ templateKey: 'in_app', channel: 'IN_APP' }),
                makeTemplate({ templateKey: 'sub', providerTemplateId: 'wx-tmpl' }),
                makeTemplate({ templateKey: 'sub2', providerTemplateId: 'wx-tmpl2' }),
                makeTemplate({ templateKey: 'sub_none', providerTemplateId: null }),
            ],
        })
        rpc.recordMark = async (_tenantId, id, status, error) => {
            marks.push({ id, status, error })
        }
        const result = await dispatchPendingRecords(rpc, 1, 10, sender)
        expect(result).toEqual({ processed: 4, sent: 2, failed: 2, skipped: 0 })
        expect(sent).toHaveLength(2)
        expect(sent[0]).toEqual({
            openId: 'openid-2',
            templateId: 'wx-tmpl',
            page: 'pages/order/detail?id=1',
            data: { thing1: { value: '订单' } },
        })
        expect(marks).toEqual([
            { id: 1, status: 'SENT', error: null },
            { id: 2, status: 'SENT', error: null },
            { id: 3, status: 'FAILED', error: '用户未订阅或已拒收消息' },
            { id: 4, status: 'FAILED', error: '模板未配置服务商模板 ID' },
        ])
    })

    it('内部发送命中幂等键直接返回，新记录立即发送并回写发送结果', async () => {
        const senderCalls: SubscriptionMessage[] = []
        const sender: SubscriptionSender = {
            send: async (message) => {
                senderCalls.push(message)
                return { ok: true, reason: null }
            },
        }
        const idempotentRpc = {} as ServiceRpc
        idempotentRpc.notifySend = async () => ({ recordId: 9, status: 'SENT', isIdempotent: true })
        await expect(
            sendInternalNotification(
                idempotentRpc,
                1,
                { bizKey: 'order:1', templateKey: 'sub', recipient: 'openid-9' },
                sender,
            ),
        ).resolves.toEqual({ recordId: 9, status: 'SENT', isIdempotent: true })
        expect(senderCalls).toHaveLength(0)

        const marks: Array<{ id: number; status: string; error: string | null }> = []
        let sendInput: unknown = null
        const rpc = {} as ServiceRpc
        rpc.notifySend = async (_tenantId, input) => {
            sendInput = input
            return { recordId: 10, status: 'PENDING', isIdempotent: false }
        }
        rpc.recordGet = async () =>
            makeRecord({
                id: 10,
                templateKey: 'sub',
                recipient: 'openid-10',
                payload: { thing1: '已发货', page: 'pages/order/detail?id=10' },
            })
        rpc.templateList = async () => ({ items: [makeTemplate({ templateKey: 'sub', providerTemplateId: 'wx-tmpl' })] })
        rpc.recordMark = async (_tenantId, id, status, error) => {
            marks.push({ id, status, error })
        }
        await expect(
            sendInternalNotification(
                rpc,
                1,
                { bizKey: 'order:10', templateKey: 'sub', recipient: 'openid-10', payload: { thing1: '已发货' } },
                sender,
            ),
        ).resolves.toEqual({ recordId: 10, status: 'SENT', isIdempotent: false })
        expect(sendInput).toEqual({
            bizKey: 'order:10',
            templateKey: 'sub',
            recipient: 'openid-10',
            payload: { thing1: '已发货' },
        })
        expect(senderCalls[0]).toEqual({
            openId: 'openid-10',
            templateId: 'wx-tmpl',
            page: 'pages/order/detail?id=10',
            data: { thing1: { value: '已发货' } },
        })
        expect(marks).toEqual([{ id: 10, status: 'SENT', error: null }])

        const missingRpc = {} as ServiceRpc
        missingRpc.notifySend = async () => ({ recordId: 11, status: 'PENDING', isIdempotent: false })
        missingRpc.recordGet = async () => null
        await expect(
            sendInternalNotification(missingRpc, 1, { bizKey: 'order:11', templateKey: 'sub', recipient: 'openid-11' }, sender),
        ).rejects.toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' })
    })

    it('内部发送路由经五段守卫处理并调用发送器，契约端点带 /service 前缀', async () => {
        const sender: SubscriptionSender = { send: async () => ({ ok: true, reason: null }) }
        let sendInput: unknown = null
        const rpc = {} as ServiceRpc
        rpc.notifySend = async (_tenantId, input) => {
            sendInput = input
            return { recordId: 21, status: 'PENDING', isIdempotent: false }
        }
        rpc.recordGet = async () => makeRecord({ id: 21, templateKey: 'sub', recipient: 'openid-21' })
        rpc.templateList = async () => ({ items: [makeTemplate({ templateKey: 'sub' })] })
        rpc.recordMark = async () => undefined
        const deps = { storage: {} as ServiceStorage, mediaCdnDomain: null }
        const route = buildRoutes(rpc, deps, { subscriptionSender: sender }).find(
            (item) => item.path === SERVICE_PATHS.internalNotifySend,
        )
        expect(route?.guards).toHaveLength(5)
        const result = await route?.handler(
            makeCtx(JSON.stringify({ bizKey: 'order:21', templateKey: 'sub', recipient: 'openid-21', payload: { thing1: 'x' } })),
        )
        expect(result?.status).toBe(200)
        expect(sendInput).toEqual({
            bizKey: 'order:21',
            templateKey: 'sub',
            recipient: 'openid-21',
            payload: { thing1: 'x' },
        })
    })
})

describe('通知记录读取与内部发送静态约束', () => {
    it('0035 与 0085 逐字同步，按租户过滤并仅授 service_role', () => {
        const sql = read('modules/mall/notify/database/schema/0035_notify_record_get.sql')
        expect(sql).toBe(read('modules/mall/notify/database/migrations/0085_notify_record_get.sql'))
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.notify_record_get(p_tenant_id bigint, p_id bigint)')
        expect(sql).toContain('WHERE r.tenant_id = p_tenant_id AND r.id = p_id')
        expect(sql).toContain('SECURITY DEFINER')
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.notify_record_get(bigint, bigint) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.notify_record_get(bigint, bigint) TO service_role;')
    })

    it('service 路由与配置接入内部端点、内部密钥与微信小程序凭据', () => {
        const routePath = read('cloudfunctions/service/lib/route-path.ts')
        expect(routePath).toContain("'/internal'")
        const shared = read('cloudfunctions/service/routes/shared.ts')
        expect(shared).toContain("internalNotifySend: '/internal/notify/send'")
        expect(shared).toContain('createInternalGuard()')
        const guards = read('cloudfunctions/service/middleware/guards.ts')
        expect(guards).toContain('SERVICE_INTERNAL_KEY')
        expect(guards).toContain('timingSafeEqual')
        const config = read('cloudfunctions/service/lib/config.ts')
        expect(config).toContain("readEnvString('SERVICE_INTERNAL_KEY')")
        expect(config).toContain("readEnvString('WECHAT_MINI_APP_ID')")
        expect(config).toContain("readEnvString('WECHAT_MINI_APP_SECRET')")
        const fnConfig = read('cloudfunctions/service/function.config.ts')
        expect(fnConfig).toContain("'SERVICE_INTERNAL_KEY'")
        expect(fnConfig).toContain("'WECHAT_MINI_APP_ID'")
        expect(fnConfig).toContain("'WECHAT_MINI_APP_SECRET'")
        const index = read('cloudfunctions/service/index.ts')
        expect(index).toContain('createServiceDomainRoutes')
        const domains = read('cloudfunctions/service/routes/domains.ts')
        expect(domains).toContain('createWechatSubscriptionSender')
        expect(domains).toContain('subscriptionSender')
    })
})
