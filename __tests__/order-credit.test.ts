/**
 * 订单创建积分接入测试：覆盖积分预留/提交/回滚编排、余额不足拒绝、降级放行与积分客户端请求构造。
 * 复用约定：内存 RPC 与 CreditClient 桩以及 fetcher 桩驱动，不连接网络与数据库。
 * 关键约束：积分服务不可用不阻断订单；余额不足拒绝下单；订单失败回滚预留。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { OrderRpc } from '../cloudfunctions/order/lib/rpc'
import type { OrderCreateInput, OrderCreateResult } from '../cloudfunctions/order/order.contracts'
import { createOrderWithCredit } from '../cloudfunctions/order/lib/order-credit'
import { OrderRequestError } from '../cloudfunctions/order/lib/response'
import {
    createCreditClient,
    CreditInsufficientError,
    CreditUnavailableError,
    type CreditClient,
    type CreditReserveRequest,
} from '../packages/fn/credit-client'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const INPUT: OrderCreateInput = {
    orderNo: 'O100',
    items: [{ skuId: 1, quantity: 1 }],
    receiverName: '张三',
    receiverPhone: '13800138000',
    receiverAddr: '上海市浦东新区',
}

const ORDER: OrderCreateResult = { id: 5, orderNo: 'O100', totalAmountCents: 1000, isIdempotent: false }

function createCreditStub(
    reserve: (input: CreditReserveRequest) => Promise<Awaited<ReturnType<CreditClient['reserve']>>>,
    commit?: (key: string) => Promise<void>,
    rollback?: (key: string) => Promise<void>,
): { client: CreditClient; calls: { reserve: CreditReserveRequest[]; commit: string[]; rollback: string[] } } {
    const calls = { reserve: [] as CreditReserveRequest[], commit: [] as string[], rollback: [] as string[] }
    const client: CreditClient = {
        enabled: true,
        reserve: async (input) => {
            calls.reserve.push(input)
            return reserve(input)
        },
        commit: async (key) => {
            calls.commit.push(key)
            if (commit !== undefined) await commit(key)
        },
        rollback: async (key) => {
            calls.rollback.push(key)
            if (rollback !== undefined) await rollback(key)
        },
    }
    return { client, calls }
}

function createOrderRpc(impl: () => Promise<OrderCreateResult> = async () => ORDER): {
    rpc: OrderRpc
    created: OrderCreateInput[]
} {
    const created: OrderCreateInput[] = []
    const rpc = {} as OrderRpc
    rpc.orderCreate = async (_tenantId, input) => {
        created.push(input)
        return impl()
    }
    return { rpc, created }
}

describe('订单创建积分编排', () => {
    it('积分客户端未配置时直接创建订单，不发起积分调用', async () => {
        const { rpc, created } = createOrderRpc()
        const disabled = createCreditClient({ baseUrl: null, internalKey: null })
        expect(disabled.enabled).toBe(false)
        await expect(createOrderWithCredit(rpc, disabled, 1, INPUT)).resolves.toEqual(ORDER)
        await expect(createOrderWithCredit(rpc, null, 1, INPUT)).resolves.toEqual(ORDER)
        expect(created).toHaveLength(2)
    })

    it('预留成功后创建订单并提交，幂等键为 order:create:{orderNo}', async () => {
        const { client, calls } = createCreditStub(async () => ({
            consumptionId: 7,
            status: 'AUTH',
            isIdempotent: false,
        }))
        const { rpc, created } = createOrderRpc()
        await expect(createOrderWithCredit(rpc, client, 1, INPUT)).resolves.toEqual(ORDER)
        expect(created).toEqual([INPUT])
        expect(calls.reserve).toEqual([
            { eventType: 'order_create', units: 1, idempotencyKey: 'order:create:O100', refId: 'O100' },
        ])
        expect(calls.commit).toEqual(['order:create:O100'])
        expect(calls.rollback).toEqual([])
    })

    it('预留命中已完成或跳过计费时不重复提交', async () => {
        for (const status of ['COMMIT', 'SKIPPED'] as const) {
            const { client, calls } = createCreditStub(async () => ({
                consumptionId: status === 'COMMIT' ? 7 : null,
                status,
                isIdempotent: true,
            }))
            const { rpc } = createOrderRpc()
            await expect(createOrderWithCredit(rpc, client, 1, INPUT)).resolves.toEqual(ORDER)
            expect(calls.commit).toEqual([])
            expect(calls.rollback).toEqual([])
        }
    })

    it('积分不足时拒绝下单并返回 422 INSUFFICIENT_CREDIT', async () => {
        const { client } = createCreditStub(async () => {
            throw new CreditInsufficientError('积分余额不足')
        })
        const { rpc, created } = createOrderRpc()
        await expect(createOrderWithCredit(rpc, client, 1, INPUT)).rejects.toMatchObject({
            status: 422,
            code: 'INSUFFICIENT_CREDIT',
        })
        expect(created).toHaveLength(0)
    })

    it('积分服务不可用时降级放行继续创建订单', async () => {
        const { client, calls } = createCreditStub(async () => {
            throw new CreditUnavailableError('积分服务请求超时')
        })
        const { rpc, created } = createOrderRpc()
        await expect(createOrderWithCredit(rpc, client, 1, INPUT)).resolves.toEqual(ORDER)
        expect(created).toHaveLength(1)
        expect(calls.commit).toEqual([])
        expect(calls.rollback).toEqual([])
    })

    it('订单创建失败回滚预留并透传原始错误，提交或回滚失败不影响结果', async () => {
        const conflict = new OrderRequestError(409, 'DUPLICATE', '订单号已存在')
        const failed = createCreditStub(async () => ({ consumptionId: 7, status: 'AUTH', isIdempotent: false }))
        const failedRpc = createOrderRpc(async () => {
            throw conflict
        })
        await expect(createOrderWithCredit(failedRpc.rpc, failed.client, 1, INPUT)).rejects.toMatchObject({
            status: 409,
            code: 'DUPLICATE',
        })
        expect(failed.calls.rollback).toEqual(['order:create:O100'])
        expect(failed.calls.commit).toEqual([])

        const rollbackFailing = createCreditStub(
            async () => ({ consumptionId: 7, status: 'AUTH', isIdempotent: false }),
            undefined,
            async () => {
                throw new CreditUnavailableError('回滚失败')
            },
        )
        await expect(createOrderWithCredit(failedRpc.rpc, rollbackFailing.client, 1, INPUT)).rejects.toMatchObject({
            status: 409,
        })

        const commitFailing = createCreditStub(
            async () => ({ consumptionId: 7, status: 'AUTH', isIdempotent: false }),
            async () => {
                throw new CreditUnavailableError('提交失败')
            },
        )
        const okRpc = createOrderRpc()
        await expect(createOrderWithCredit(okRpc.rpc, commitFailing.client, 1, INPUT)).resolves.toEqual(ORDER)
        expect(commitFailing.calls.commit).toEqual(['order:create:O100'])
    })
})

function jsonResponse(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('积分内部调用客户端', () => {
    it('按配置构造请求地址与鉴权头并解析预留结果', async () => {
        const calls: { readonly url: string; readonly init?: RequestInit }[] = []
        const fetcher = async (url: string, init?: RequestInit): Promise<Response> => {
            calls.push({ url, ...(init === undefined ? {} : { init }) })
            return jsonResponse(200, {
                requestId: 'r1',
                result: { consumptionId: 3, status: 'AUTH', isIdempotent: false },
            })
        }
        const client = createCreditClient({ baseUrl: 'https://credit.example.test/', internalKey: 'secret-key' }, fetcher)
        expect(client.enabled).toBe(true)
        await expect(
            client.reserve({ eventType: 'order_create', units: 1, idempotencyKey: 'k1', refId: 'O1' }),
        ).resolves.toEqual({ consumptionId: 3, status: 'AUTH', isIdempotent: false })
        expect(calls[0]?.url).toBe('https://credit.example.test/credit/internal/reserve')
        const headers = calls[0]?.init?.headers as Record<string, string> | undefined
        expect(headers?.['Authorization']).toBe('Bearer secret-key')
        expect(headers?.['Content-Type']).toBe('application/json')
        expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
            eventType: 'order_create',
            units: 1,
            idempotencyKey: 'k1',
            refId: 'O1',
        })
        await client.commit('k1')
        await client.rollback('k1')
        expect(calls[1]?.url).toBe('https://credit.example.test/credit/internal/commit')
        expect(calls[2]?.url).toBe('https://credit.example.test/credit/internal/rollback')
        expect(JSON.parse(String(calls[1]?.init?.body))).toEqual({ idempotencyKey: 'k1' })
    })

    it('未配置服务地址或密钥时禁用且不发起请求', async () => {
        let isFetched = false
        const fetcher = async (): Promise<Response> => {
            isFetched = true
            return jsonResponse(200, { result: {} })
        }
        for (const options of [
            { baseUrl: null, internalKey: 'k' },
            { baseUrl: 'https://x.test', internalKey: null },
            { baseUrl: '', internalKey: '' },
        ]) {
            const client = createCreditClient(options, fetcher)
            expect(client.enabled).toBe(false)
            await expect(
                client.reserve({ eventType: 'order_create', units: 1, idempotencyKey: 'k1' }),
            ).resolves.toBeNull()
            await expect(client.commit('k1')).resolves.toBeUndefined()
            await expect(client.rollback('k1')).resolves.toBeUndefined()
        }
        expect(isFetched).toBe(false)
    })

    it('余额不足抛出专用错误，服务异常、超时与网络失败归一为不可用', async () => {
        const reserve = { eventType: 'order_create', units: 1, idempotencyKey: 'k1' }
        const insufficient = createCreditClient(
            { baseUrl: 'https://x.test', internalKey: 'k' },
            async () => jsonResponse(422, { code: 'INSUFFICIENT_CREDIT', message: '积分余额不足' }),
        )
        await expect(insufficient.reserve(reserve)).rejects.toBeInstanceOf(CreditInsufficientError)

        const unavailable = createCreditClient(
            { baseUrl: 'https://x.test', internalKey: 'k' },
            async () => jsonResponse(503, { code: 'SERVICE_UNAVAILABLE', message: '服务暂不可用' }),
        )
        await expect(unavailable.reserve(reserve)).rejects.toBeInstanceOf(CreditUnavailableError)

        const other422 = createCreditClient(
            { baseUrl: 'https://x.test', internalKey: 'k' },
            async () => jsonResponse(422, { code: 'PRICE_NOT_CONFIGURED', message: '功能单价未配置' }),
        )
        await expect(other422.reserve(reserve)).rejects.toBeInstanceOf(CreditUnavailableError)

        const aborted = createCreditClient({ baseUrl: 'https://x.test', internalKey: 'k' }, async () => {
            const error = new Error('aborted')
            error.name = 'AbortError'
            throw error
        })
        await expect(aborted.reserve(reserve)).rejects.toBeInstanceOf(CreditUnavailableError)

        const offline = createCreditClient({ baseUrl: 'https://x.test', internalKey: 'k' }, async () => {
            throw new Error('ECONNREFUSED')
        })
        await expect(offline.reserve(reserve)).rejects.toBeInstanceOf(CreditUnavailableError)
    })

    it('订单入口与配置接线包含积分服务地址与内部密钥', () => {
        const orders = read('cloudfunctions/order/routes/orders.ts')
        expect(orders).toContain('createOrderWithCredit')
        expect(orders).toContain('credit: CreditClient | null = null')
        const index = read('cloudfunctions/order/index.ts')
        expect(index).toContain('createCreditClient')
        expect(index).toContain('buildRoutes(rpc, creditClient, createLazySceneCustomerVerifier(config))')
        const config = read('cloudfunctions/order/lib/config.ts')
        expect(config).toContain("readEnvString('CREDIT_SERVICE_URL')")
        expect(config).toContain("readEnvString('CREDIT_INTERNAL_KEY')")
        const fnConfig = read('cloudfunctions/order/function.config.ts')
        expect(fnConfig).toContain("'CREDIT_SERVICE_URL'")
        expect(fnConfig).toContain("'CREDIT_INTERNAL_KEY'")
    })
})
