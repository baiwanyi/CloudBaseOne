/**
 * 通知云函数测试：校验 service 路由装配、模板与记录处理器透传、错误透出与请求体 tenantId 隔离。
 * 复用约定：处理器以内存 RPC 桩驱动，不连接数据库、不启 HTTP。
 * 关键约束：读用 notify:read、写用 notify:update；模板保存与记录重试均只接受白名单字段。
 */
import { describe, expect, it } from 'vitest'
import type { ServiceRpc } from '../cloudfunctions/service/lib/rpc'
import type { ServiceStorage } from '../cloudfunctions/service/lib/storage'
import type { ServiceScope } from '../cloudfunctions/service/middleware/context'
import type { NotificationRecordItem, NotifyTemplateItem } from '../cloudfunctions/service/notify.contracts'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { ServiceRequestError } from '../cloudfunctions/service/lib/response'
import { createServiceScope } from '../cloudfunctions/service/middleware/context'
import { NotifyEndpoint } from '../cloudfunctions/service/notify.contracts'
import { buildRoutes } from '../cloudfunctions/service/routes'
import { SERVICE_PATHS } from '../cloudfunctions/service/routes/shared'

const NOW = 1_800_000_000_000
const FILE_DEPS = { storage: {} as ServiceStorage, mediaCdnDomain: null }

function makeCtx(rawBody: string): RouteContext<ServiceScope> {
    const scope = createServiceScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/notify/templates/list',
        path: '/notify/templates/list',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
    return { request, scope, params: {} }
}

function findRoute(rpc: ServiceRpc, path: string) {
    const route = buildRoutes(rpc, FILE_DEPS).find((item) => item.path === path)
    if (route === undefined) throw new Error(`缺少路由：${path}`)
    return route
}

describe('通知云函数路由与处理器', () => {
    it('装配 13 条 POST 服务端点且契约前缀一致', () => {
        const routes = buildRoutes({} as ServiceRpc, FILE_DEPS)
        expect(routes).toHaveLength(13)
        expect(
            routes.every(
                (route) =>
                    route.method === 'POST'
                    && route.guards?.length === (route.path === SERVICE_PATHS.fileSignedUrl ? 4 : 5),
            ),
        ).toBe(true)
        for (const path of Object.values(SERVICE_PATHS)) {
            expect(routes.map((route) => route.path)).toContain(path)
        }
        expect(NotifyEndpoint.TEMPLATES_LIST).toBe(`/service${SERVICE_PATHS.templatesList}`)
        expect(NotifyEndpoint.RECORDS_RETRY).toBe(`/service${SERVICE_PATHS.recordsRetry}`)
    })

    it('模板保存与记录查询透传身份租户，忽略请求体 tenantId', async () => {
        const rpc = {} as ServiceRpc
        let upsertCaptured: unknown = null
        let listCaptured: unknown = null
        rpc.templateUpsert = async (tenantId, input) => {
            upsertCaptured = { tenantId, input }
            return { id: 1, templateKey: 'order_paid', version: 2, enabled: true, channel: 'SUBSCRIBE' }
        }
        rpc.recordList = async (tenantId, query) => {
            listCaptured = { tenantId, query }
            return { items: [], total: 0, page: 1, pageSize: 20 }
        }
        const upsertResult = await findRoute(rpc, SERVICE_PATHS.templatesUpsert).handler(
            makeCtx(JSON.stringify({ templateKey: 'order_paid', title: '订单支付', enabled: true, tenantId: 9 })),
        )
        expect(upsertResult.status).toBe(200)
        expect(upsertCaptured).toEqual({
            tenantId: 1,
            input: { templateKey: 'order_paid', title: '订单支付', enabled: true },
        })
        const listResult = await findRoute(rpc, SERVICE_PATHS.recordsList).handler(
            makeCtx(JSON.stringify({ page: 1, pageSize: 20, status: 'FAILED', keyword: 'O1', tenantId: 9 })),
        )
        expect(listResult.status).toBe(200)
        expect(listCaptured).toEqual({
            tenantId: 1,
            query: { page: 1, pageSize: 20, status: 'FAILED', keyword: 'O1' },
        })
    })

    it('非法模板标识归一 400，记录重试业务错误透出', async () => {
        const rpc = {} as ServiceRpc
        rpc.recordRetry = async () => {
            throw new ServiceRequestError(400, 'VALIDATION', '仅失败记录可重试')
        }
        await expect(
            findRoute(rpc, SERVICE_PATHS.templatesUpsert).handler(
                makeCtx(JSON.stringify({ templateKey: 'Bad Key', title: 'x' })),
            ),
        ).rejects.toMatchObject({ status: 400 })
        await expect(
            findRoute(rpc, SERVICE_PATHS.recordsRetry).handler(makeCtx(JSON.stringify({ id: 3 }))),
        ).rejects.toMatchObject({ status: 400, code: 'VALIDATION' })
    })

    it('派发器把站内通知标 SENT，订阅消息与模板异常标 FAILED，单条异常计 skipped', async () => {
        const record = (id: number, templateKey: string): NotificationRecordItem => ({
            id,
            bizKey: `biz-${id}`,
            templateKey,
            recipient: 'openid-1',
            payload: {},
            status: 'PENDING',
            retryCount: 0,
            lastError: null,
            sentAt: null,
            createdAt: '2026-12-26T00:00:00Z',
            updatedAt: '2026-12-26T00:00:00Z',
        })
        const template = (
            templateKey: string,
            channel: 'IN_APP' | 'SUBSCRIBE',
            enabled = true,
        ): NotifyTemplateItem => ({
            id: 1,
            templateKey,
            title: templateKey,
            channel,
            providerTemplateId: null,
            content: '',
            enabled,
            version: 1,
            createdAt: '2026-12-26T00:00:00Z',
            updatedAt: '2026-12-26T00:00:00Z',
        })
        const rpc = {} as ServiceRpc
        const marks: Array<{ id: number; status: string; error: string | null }> = []
        let capturedQuery: unknown = null
        rpc.recordList = async (_tenantId, input) => {
            capturedQuery = input
            return {
                items: [
                    record(1, 'in_app'),
                    record(2, 'sub'),
                    record(3, 'off'),
                    record(4, 'missing'),
                    record(5, 'in_app_fail'),
                ],
                total: 5,
                page: 1,
                pageSize: 10,
            }
        }
        rpc.templateList = async () => ({
            items: [
                template('in_app', 'IN_APP'),
                template('sub', 'SUBSCRIBE'),
                template('off', 'IN_APP', false),
                template('in_app_fail', 'IN_APP'),
            ],
        })
        rpc.recordMark = async (_tenantId, id, status, error) => {
            if (id === 5) throw new ServiceRequestError(400, 'VALIDATION', '当前状态不允许更新发送结果')
            marks.push({ id, status, error })
        }
        const result = await findRoute(rpc, SERVICE_PATHS.recordsDispatch).handler(makeCtx(JSON.stringify({ limit: 10 })))
        expect(capturedQuery).toEqual({ page: 1, pageSize: 10, status: 'PENDING' })
        expect(result.status).toBe(200)
        expect(result.payload.result).toEqual({ processed: 5, sent: 1, failed: 3, skipped: 1 })
        expect(marks).toEqual([
            { id: 1, status: 'SENT', error: null },
            { id: 2, status: 'FAILED', error: '订阅消息通道未配置' },
            { id: 3, status: 'FAILED', error: '模板不存在或已停用' },
            { id: 4, status: 'FAILED', error: '模板不存在或已停用' },
        ])
    })
})
