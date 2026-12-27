/**
 * 物流云函数测试：校验 9 条路由装配、账号凭证加密后入 RPC、运单与打印处理器及错误透出。
 * 复用约定：处理器以内存 RPC 桩驱动，不连接数据库；凭证加解密使用同一派生密钥往返验证。
 * 关键约束：请求体 tenantId 被忽略；明文凭证不出现在 RPC 入参；运单不存在返回 404。
 */
import { beforeAll, describe, expect, it } from 'vitest'
import type { LogisticsRpc } from '../cloudfunctions/logistics/lib/rpc'
import type { LogisticsScope } from '../cloudfunctions/logistics/middleware/context'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { resetConfigForTest } from '../cloudfunctions/logistics/lib/config'
import { decryptCredential, encryptCredential } from '../cloudfunctions/logistics/lib/credential'
import { LogisticsEndpoint } from '../cloudfunctions/logistics/logistics.contracts'
import { createLogisticsScope } from '../cloudfunctions/logistics/middleware/context'
import { buildRoutes } from '../cloudfunctions/logistics/routes'
import { LOGISTICS_PATHS } from '../cloudfunctions/logistics/routes/shared'

const NOW = 1_800_000_000_000

beforeAll(() => {
    process.env['CLOUDBASE_ENV_ID'] = 'test-env'
    process.env['CLOUDBASE_APIKEY'] = 'test-api-key-for-logistics'
    resetConfigForTest()
})

function makeCtx(rawBody: string): RouteContext<LogisticsScope> {
    const scope = createLogisticsScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/accounts/list',
        path: '/accounts/list',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
    return { request, scope, params: {} }
}

function findRoute(rpc: LogisticsRpc, path: string) {
    const route = buildRoutes(rpc).find((item) => item.path === path)
    if (route === undefined) throw new Error(`缺少路由：${path}`)
    return route
}

describe('物流云函数路由与处理器', () => {
    it('装配 10 条 POST 路由且契约前缀一致', () => {
        const routes = buildRoutes({} as LogisticsRpc)
        expect(routes).toHaveLength(10)
        expect(
            routes.every(
                (route) =>
                    route.method === 'POST'
                    && route.guards?.length === (route.path === LOGISTICS_PATHS.callback ? 2 : 5),
            ),
        ).toBe(true)
        expect(LogisticsEndpoint.ACCOUNTS_LIST).toBe(`/logistics${LOGISTICS_PATHS.accountsList}`)
        expect(LogisticsEndpoint.PRINT_RECORD_CREATE).toBe(`/logistics${LOGISTICS_PATHS.printRecordCreate}`)
    })

    it('凭证加密可往返且账号绑定以密文入 RPC，明文不泄露', async () => {
        const secret = 'test-api-key-for-logistics'
        const cipher = encryptCredential(secret, 'plain-token')
        expect(cipher.startsWith('v1:')).toBe(true)
        expect(cipher).not.toContain('plain-token')
        expect(decryptCredential(secret, cipher)).toBe('plain-token')
        const rpc = {} as LogisticsRpc
        let captured: unknown = null
        rpc.accountUpsert = async (tenantId, payload) => {
            captured = { tenantId, payload }
            return { id: 1, provider: payload.provider as 'WECHAT_EXPRESS', courierCode: payload.courierCode, accountNoMasked: '****1234', status: 1 }
        }
        const result = await findRoute(rpc, LOGISTICS_PATHS.accountsUpsert).handler(
            makeCtx(JSON.stringify({ provider: 'WECHAT_EXPRESS', courierCode: 'SF', accountNo: '123456', credential: 'plain-token', tenantId: 9 })),
        )
        expect(result.status).toBe(200)
        const record = captured as { tenantId: number; payload: { provider: string; encryptedCredential: string; courierCode: string; accountNo: string } }
        expect(record.tenantId).toBe(1)
        expect(record.payload.courierCode).toBe('SF')
        expect(record.payload.accountNo).toBe('123456')
        expect(record.payload.encryptedCredential.startsWith('v1:')).toBe(true)
        expect(record.payload.encryptedCredential).not.toContain('plain-token')
        await expect(
            findRoute(rpc, LOGISTICS_PATHS.accountsUpsert).handler(makeCtx(JSON.stringify({ provider: 'WECHAT_EXPRESS', accountNo: '1', credential: '' }))),
        ).rejects.toMatchObject({ status: 400 })
    })

    it('运单获取不存在返回 404，打印记录传入会话操作人', async () => {
        const rpc = {} as LogisticsRpc
        rpc.deliveryGet = async () => null
        let printCaptured: unknown = null
        rpc.printRecordCreate = async (tenantId, payload) => {
            printCaptured = { tenantId, payload }
            return { id: 2, waybillNo: payload.waybillNo, printSize: '76x130', printTemplate: 'SF', status: 'SUCCESS', batchId: null, printedAt: '2026-12-26T00:00:00Z' }
        }
        await expect(
            findRoute(rpc, LOGISTICS_PATHS.deliveryGet).handler(makeCtx('{"id":9}')),
        ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' })
        const printed = await findRoute(rpc, LOGISTICS_PATHS.printRecordCreate).handler(
            makeCtx(JSON.stringify({ waybillNo: 'WB1', printSize: '76x130', printTemplate: 'SF', tenantId: 9 })),
        )
        expect(printed.status).toBe(200)
        expect(printCaptured).toEqual({
            tenantId: 1,
            payload: { waybillNo: 'WB1', printSize: '76x130', printTemplate: 'SF', operatorId: 'uid-1' },
        })
    })
})
