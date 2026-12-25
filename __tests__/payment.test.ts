/**
 * 支付体系单元测试：覆盖字段校验、路由装配与微信支付签名/验签/解密安全原语。
 * 复用约定：纯函数与内存 RPC 桩直接调用，不连数据库、不访问支付网关。
 * 关键约束：统一下单拒绝金额字段；回调验签失败必须拒绝；配置变更必须二次确认且仅存卡号后四位。
 */
import crypto from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { PaymentRpc } from '../cloudfunctions/payment/lib/rpc'
import type { SessionAuthStore } from '../cloudfunctions/payment/lib/session-auth'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { PaymentRequestError } from '../cloudfunctions/payment/lib/response'
import {
    assertAllowedHost,
    buildAuthorization,
    buildMiniProgramPayParams,
    decryptResource,
    verifyNotifySignature,
} from '../cloudfunctions/payment/lib/wechat-pay'
import { createPaymentScope, type PaymentScope } from '../cloudfunctions/payment/middleware/context'
import { buildRoutes } from '../cloudfunctions/payment/routes'
import {
    configUpdateSchema,
    parseBody,
    refundApplySchema,
    unifiedOrderSchema,
} from '../cloudfunctions/payment/routes/fields'
import { PAYMENT_PATHS } from '../cloudfunctions/payment/routes/shared'
import { PaymentPermission } from '../modules/payment/payment.contracts'

const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<PaymentScope> {
    const scope = createPaymentScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 'default'
    scope.uid = 'uid-1'
    const request: CloudFunctionRequest = {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/payments/unified-order',
        path: '/payments/unified-order',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
    return { request, scope, params: {} }
}

function createStore(): SessionAuthStore {
    return { getSession: async () => null, readPermissions: async () => [] }
}

describe('支付契约与字段校验', () => {
    it('权限码与模块目录独立', () => {
        expect(PaymentPermission.READ).toBe('payment:read')
        expect(PaymentPermission.UPDATE).toBe('payment:update')
    })

    it('统一下单拒绝前端传入金额字段', () => {
        expect(parseBody(unifiedOrderSchema, { rawBody: '{"orderId":1}' })).toEqual({ orderId: 1 })
        expect(() =>
            parseBody(unifiedOrderSchema, {
                rawBody: '{"orderId":1,"amountCents":100}',
            }),
        ).toThrow(PaymentRequestError)
    })

    it('退款申请要求正整数金额与原因', () => {
        expect(
            parseBody(refundApplySchema, {
                rawBody: '{"paymentId":1,"amountCents":100,"reason":"质量问题"}',
            }),
        ).toMatchObject({ amountCents: 100 })
        expect(() =>
            parseBody(refundApplySchema, {
                rawBody: '{"paymentId":1,"amountCents":0,"reason":""}',
            }),
        ).toThrow(PaymentRequestError)
    })

    it('配置变更要求二次确认且仅存银行卡后四位', () => {
        expect(
            parseBody(configUpdateSchema, {
                rawBody: '{"accessMode":"MP_MERCHANT","bankCardLast4":"1234","isConfirmed":true}',
            }),
        ).toMatchObject({ bankCardLast4: '1234', isConfirmed: true })
        expect(() =>
            parseBody(configUpdateSchema, {
                rawBody: '{"accessMode":"MP_MERCHANT","isConfirmed":false}',
            }),
        ).toThrow(PaymentRequestError)
        expect(() =>
            parseBody(configUpdateSchema, {
                rawBody: '{"accessMode":"MP_MERCHANT","bankCardLast4":"622202123456789","isConfirmed":true}',
            }),
        ).toThrow(PaymentRequestError)
    })
})

describe('支付路由装配', () => {
    it('管理面 11 条、回调面 2 条与公开面 1 条端点分别装配守卫', () => {
        const routes = buildRoutes({} as PaymentRpc, createStore(), {
            appId: 'app',
            mchId: 'mch',
            apiV3Key: 'key',
            privateKey: 'pem',
            serialNo: 'sn',
            publicKeyId: 'pkid',
            publicKey: 'pem',
            notifyUrl: 'https://example.com/notify',
        })
        expect(routes).toHaveLength(14)
        expect(routes.map((route) => route.path)).toContain(PAYMENT_PATHS.unifiedOrder)
        expect(routes.map((route) => route.path)).toContain(PAYMENT_PATHS.payCallback)
        expect(
            routes.filter((route) => route.path.startsWith('/callbacks/')).every((route) => route.guards?.length === 3),
        ).toBe(true)
        expect(
            routes.filter((route) => route.path.startsWith('/public/')).every((route) => route.guards?.length === 2),
        ).toBe(true)
        expect(
            routes
                .filter((route) => !route.path.startsWith('/callbacks/') && !route.path.startsWith('/public/'))
                .every((route) => route.guards?.length === 5),
        ).toBe(true)
    })

    it('支付记录列表处理器透传租户与筛选', async () => {
        const calls: Array<Record<string, unknown>> = []
        const rpc = {
            paymentList: async (tenantId: string, query: Record<string, unknown>) => {
                calls.push({ tenantId, query })
                return { items: [], total: 0, page: 1, pageSize: 20 }
            },
        } as PaymentRpc
        const route = buildRoutes(rpc, createStore(), null).find((item) => item.path === PAYMENT_PATHS.paymentsList)
        if (route === undefined) throw new Error('缺少支付列表路由')
        const result = await route.handler(makeCtx('{"page":1,"pageSize":20,"status":"PAID"}'))
        expect(result.status).toBe(200)
        expect(calls).toEqual([{ tenantId: 'default', query: { page: 1, pageSize: 20, status: 'PAID' } }])
    })

    it('回调凭证未就绪时返回 FAIL 且不推进订单', async () => {
        const route = buildRoutes({} as PaymentRpc, createStore(), null).find(
            (item) => item.path === PAYMENT_PATHS.payCallback,
        )
        if (route === undefined) throw new Error('缺少支付回调路由')
        const result = await route.handler(makeCtx('{}'))
        expect(result.status).toBe(500)
        expect(result.payload).toMatchObject({ code: 'FAIL' })
    })
})

describe('微信支付安全原语', () => {
    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
        modulusLength: 2048,
        publicKeyEncoding: { type: 'spki', format: 'pem' },
        privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    })

    it('域名白名单拒绝非微信支付主机', () => {
        expect(() => assertAllowedHost('https://api.mch.weixin.qq.com/v3/pay')).not.toThrow()
        expect(() => assertAllowedHost('https://evil.example.com/v3/pay')).toThrow('白名单')
    })

    it('生成 APIv3 Authorization 与小程序支付参数', () => {
        const auth = buildAuthorization('POST', '/v3/pay/transactions/jsapi', '{}', 'mch-1', 'sn-1', privateKey)
        expect(auth).toContain('WECHATPAY2-SHA256-RSA2048')
        expect(auth).toContain('mchid="mch-1"')
        const params = buildMiniProgramPayParams('app-1', 'prepay_1', privateKey)
        expect(params.package).toBe('prepay_id=prepay_1')
        expect(params.paySign.length).toBeGreaterThan(20)
    })

    it('回调验签通过并拒绝过期或篡改内容', () => {
        const timestamp = String(Math.floor(Date.now() / 1000))
        const nonce = 'nonce-123'
        const rawBody = '{"id":"evt-1"}'
        const signature = crypto
            .createSign('RSA-SHA256')
            .update(`${timestamp}\n${nonce}\n${rawBody}\n`)
            .sign(privateKey, 'base64')
        const headers = {
            'wechatpay-timestamp': timestamp,
            'wechatpay-nonce': nonce,
            'wechatpay-signature': signature,
        }
        expect(verifyNotifySignature(rawBody, headers, publicKey)).toBe(true)
        expect(verifyNotifySignature('{"id":"evt-2"}', headers, publicKey)).toBe(false)
        expect(verifyNotifySignature(rawBody, { ...headers, 'wechatpay-timestamp': '100' }, publicKey)).toBe(false)
    })

    it('AES-256-GCM 解密回调资源', () => {
        const apiV3Key = 'test-api-v3-key-32-bytes-long'
        const key = crypto.createHash('sha256').update(apiV3Key).digest()
        const nonce = '1234567890123456'
        const aad = 'transaction'
        const plain = JSON.stringify({ out_trade_no: 'O123', amount: { total: 990 } })
        const cipher = crypto.createCipheriv('aes-256-gcm', key, Buffer.from(nonce))
        cipher.setAAD(Buffer.from(aad))
        const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
        const tag = cipher.getAuthTag()
        const ciphertext = Buffer.concat([encrypted, tag]).toString('base64')
        const decrypted = decryptResource(ciphertext, nonce, aad, apiV3Key)
        expect(decrypted.out_trade_no).toBe('O123')
        expect(decrypted.amount?.total).toBe(990)
    })
})
