/**
 * 会员读模型 RPC 与云函数路由测试：校验 0016/0058 同步授权、路由装配与处理器响应/脱敏行为。
 * 复用约定：纯函数直接调用，处理器以内存 RPC 桩与最小请求上下文驱动，不连数据库、不启 HTTP。
 * 关键约束：输出必须脱敏 openid、内部写入缺省操作人取作用域、参数非法归一 400。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MemberCustomerRow, MemberRpc } from '../cloudfunctions/member/lib/rpc'
import type { MemberScope } from '../cloudfunctions/member/middleware/context'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import type { CloudFunctionRequest } from 'cloudfunctionone/runtime/middleware'
import { maskOpenid } from '../cloudfunctions/member/lib/dto'
import { MemberRequestError } from '../cloudfunctions/member/lib/response'
import { createMemberScope } from '../cloudfunctions/member/middleware/context'
import { buildRoutes } from '../cloudfunctions/member/routes'
import { MEMBER_PATHS } from '../cloudfunctions/member/routes/shared'

const NOW = 1_800_000_000_000
const READ_RPC_SCHEMA = 'modules/mall/member/database/schema/0016_member_read_rpc.sql'
const READ_RPC_MIGRATION = 'modules/mall/member/database/migrations/0058_member_read_rpc.sql'

function createRpc(): MemberRpc {
    return {} as MemberRpc
}

function makeRequest(rawBody: string): CloudFunctionRequest {
    return {
        event: null,
        requestId: 'req-1',
        startedAt: NOW,
        method: 'POST',
        rawPath: '/members/list',
        path: '/members/list',
        headers: { 'content-type': 'application/json' },
        query: {},
        rawBody,
        bodyBytes: rawBody.length,
        bodyDigest: '',
        clientIp: '1.2.3.4',
    }
}

function makeCtx(rawBody: string): RouteContext<MemberScope> {
    const scope = createMemberScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.operator = 'internal:key12345'
    return { request: makeRequest(rawBody), scope, params: {} }
}

const row: MemberCustomerRow = {
    id: 7,
    openid: 'oABCDEFGH12345678',
    unionId: null,
    nickname: '张三',
    avatar: null,
    phone: 'cipher-phone',
    birthday: '1990-01-02',
    status: 1,
    createdAt: 1000,
    updatedAt: 2000,
}

describe('会员读模型 RPC', () => {
    it('schema 与 migration 逐字同步，撤销 PUBLIC 仅授 service_role', () => {
        const schema = readFileSync(resolve(process.cwd(), READ_RPC_SCHEMA), 'utf8')
        const migration = readFileSync(resolve(process.cwd(), READ_RPC_MIGRATION), 'utf8')
        expect(schema).toBe(migration)
        for (const signature of ['member_customer_get(bigint, bigint)', 'member_balance_get(bigint, bigint)']) {
            expect(schema).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(schema).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
        expect(schema).toContain('SECURITY DEFINER')
        expect(schema).toContain("ORDER BY g.id DESC LIMIT 1")
        expect(schema).toContain("ORDER BY p.id DESC LIMIT 1")
    })

    it('openid 掩码保留前 4 后 4 位，短值整体掩码', () => {
        expect(maskOpenid('oABCDEFGH12345678')).toBe('oABC***5678')
        expect(maskOpenid('oABC123')).toBe('***')
        expect(maskOpenid('12345678')).toBe('***')
    })
})

describe('会员路由装配与处理器', () => {
    it('装配 20 条 POST 端点且管理面与内部面守卫独立', () => {
        const routes = buildRoutes(createRpc())
        expect(routes).toHaveLength(20)
        routes.forEach((route) => {
            expect(route.method).toBe('POST')
            expect(route.guards?.length).toBe(5)
        })
        expect(routes.map((route) => route.path)).toContain(MEMBER_PATHS.membersList)
        expect(routes.map((route) => route.path)).toContain(MEMBER_PATHS.internalWalletApply)
    })

    it('会员列表透传租户与分页偏移并脱敏 openid 与手机号', async () => {
        const rpc = createRpc()
        const captured: unknown[] = []
        rpc.customerList = async (tenantId, keyword, limit, offset) => {
            captured.push({ tenantId, keyword, limit, offset })
            return { total: 1, list: [row] }
        }
        const route = buildRoutes(rpc).find((item) => item.path === MEMBER_PATHS.membersList)
        if (route === undefined) throw new Error('缺少列表路由')
        const result = await route.handler(
            makeCtx(JSON.stringify({ keyword: '张', page: 2, pageSize: 10 })),
        )
        expect(result.status).toBe(200)
        expect(captured[0]).toEqual({ tenantId: 1, keyword: '张', limit: 10, offset: 10 })
        expect(result.payload.result).toMatchObject({ total: 1, page: 2, pageSize: 10 })
        const serialized = JSON.stringify(result.payload.result)
        expect(serialized).toContain('oABC***5678')
        expect(serialized).not.toContain('oABCDEFGH12345678')
        expect(serialized).not.toContain('cipher-phone')
    })

    it('会员详情不存在返回 404，存在时返回主体与三账本余额汇总', async () => {
        const rpc = createRpc()
        rpc.customerGet = async () => null
        const route = buildRoutes(rpc).find((item) => item.path === MEMBER_PATHS.membersGet)
        if (route === undefined) throw new Error('缺少详情路由')
        await expect(route.handler(makeCtx(JSON.stringify({ id: 99 })))).rejects.toMatchObject({
            status: 404,
            code: 'NOT_FOUND',
        })

        rpc.customerGet = async () => row
        rpc.balanceGet = async () => ({
            growthAmount: 10,
            pointAmount: 20,
            balanceCents: 300,
            bonusBalanceCents: 40,
            walletVersion: 2,
        })
        const result = await route.handler(makeCtx(JSON.stringify({ id: 7 })))
        expect(result.status).toBe(200)
        expect(result.payload.result).toMatchObject({
            item: { id: 7, openidMasked: 'oABC***5678', status: 1 },
            balance: { growthAmount: 10, pointAmount: 20, balanceCents: 300, bonusBalanceCents: 40 },
        })
    })

    it('流水分页透传账本类型与偏移，非法入参归一 400', async () => {
        const rpc = createRpc()
        const captured: unknown[] = []
        rpc.ledgerList = async (tenantId, customerId, ledger, limit, offset) => {
            captured.push({ tenantId, customerId, ledger, limit, offset })
            return { total: 3, list: [] }
        }
        const route = buildRoutes(rpc).find((item) => item.path === MEMBER_PATHS.membersLedgerList)
        if (route === undefined) throw new Error('缺少流水路由')
        const result = await route.handler(
            makeCtx(JSON.stringify({ customerId: 7, ledger: 'wallet', page: 2, pageSize: 10 })),
        )
        expect(result.status).toBe(200)
        expect(captured[0]).toEqual({ tenantId: 1, customerId: 7, ledger: 'wallet', limit: 10, offset: 10 })
        await expect(
            route.handler(makeCtx(JSON.stringify({ customerId: 0, ledger: 'bad' }))),
        ).rejects.toMatchObject({ status: 400, code: 'PARAMS_INVALID' })
    })

    it('内部建档透传 openid 与已定义字段，未传字段不进 payload', async () => {
        const rpc = createRpc()
        const captured: unknown[] = []
        rpc.customerUpsert = async (tenantId, openid, payload) => {
            captured.push({ tenantId, openid, payload })
            return row
        }
        const route = buildRoutes(rpc).find((item) => item.path === MEMBER_PATHS.internalCustomerUpsert)
        if (route === undefined) throw new Error('缺少内部建档路由')
        const result = await route.handler(
            makeCtx(JSON.stringify({ openid: 'oABC123', nickname: '李四' })),
        )
        expect(result.status).toBe(200)
        expect(captured[0]).toEqual({ tenantId: 1, openid: 'oABC123', payload: { nickname: '李四' } })
        expect(result.payload.result).toMatchObject({ item: { openidMasked: 'oABC***5678' } })
        expect(JSON.stringify(result.payload.result)).not.toContain('oABC123')
    })

    it('内部账本写入缺省操作人取作用域，业务错误原样透出', async () => {
        const rpc = createRpc()
        let captured: unknown = null
        rpc.walletApply = async (tenantId, input) => {
            captured = { tenantId, input }
            return { idempotent: false, ledgerId: 12, balanceCents: 700, bonusBalanceCents: 50, version: 4 }
        }
        const route = buildRoutes(rpc).find((item) => item.path === MEMBER_PATHS.internalWalletApply)
        if (route === undefined) throw new Error('缺少内部储值路由')
        const result = await route.handler(
            makeCtx(JSON.stringify({ customerId: 7, type: 'CONSUME', amountCents: -300 })),
        )
        expect(result.status).toBe(200)
        expect(captured).toEqual({
            tenantId: 1,
            input: { customerId: 7, type: 'CONSUME', amountCents: -300, operator: 'internal:key12345' },
        })
        expect(result.payload.result).toMatchObject({ idempotent: false, ledgerId: 12, version: 4 })

        rpc.pointApply = async () => {
            throw new MemberRequestError(422, 'INSUFFICIENT', '成长值或积分余额不足')
        }
        const pointRoute = buildRoutes(rpc).find((item) => item.path === MEMBER_PATHS.internalPointApply)
        if (pointRoute === undefined) throw new Error('缺少内部积分路由')
        await expect(
            pointRoute.handler(makeCtx(JSON.stringify({ customerId: 7, type: 'USE', changeAmount: -5 }))),
        ).rejects.toMatchObject({ status: 422, code: 'INSUFFICIENT' })
    })
})
