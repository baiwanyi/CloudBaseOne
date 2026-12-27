/**
 * 会员签到、积分过期与等级权益测试：校验 0050/0101 同步、幂等约束与 3 条云函数端点。
 * 复用约定：SQL 静态断言与内存 RPC 桩驱动，不连接数据库；线上行为由迁移冒烟验证。
 * 关键约束：签到按日幂等并阶梯奖励，积分过期按流水批次幂等冲减，等级由成长值推导。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { MemberRpc } from '../cloudfunctions/member/lib/rpc'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { MemberEndpoint } from '../cloudfunctions/member/member.contracts'
import { createMemberScope, type MemberScope } from '../cloudfunctions/member/middleware'
import { buildRoutes } from '../cloudfunctions/member/routes'
import { memberCheckinSchema, memberLevelGetSchema, memberPointExpireSchema } from '../cloudfunctions/member/routes/fields'
import { MEMBER_PATHS } from '../cloudfunctions/member/routes/shared'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000

function makeCtx(rawBody: string): RouteContext<MemberScope> {
    const scope = createMemberScope({ requestId: 'req-1', startedAt: NOW })
    scope.tenantId = 1
    scope.uid = 'uid-1'
    return {
        request: {
            event: null,
            requestId: 'req-1',
            startedAt: NOW,
            method: 'POST',
            rawPath: '/internal/checkin',
            path: '/internal/checkin',
            headers: { 'content-type': 'application/json' },
            query: {},
            rawBody,
            bodyBytes: rawBody.length,
            bodyDigest: '',
            clientIp: '1.2.3.4',
        },
        scope,
        params: {},
    }
}

describe('会员互动数据模型', () => {
    it('0050 与 0101 逐字同步，签到表 FORCE RLS 与三函数授权完整', () => {
        const sql = read('modules/mall/member/database/schema/0050_member_engagement.sql')
        expect(sql).toBe(read('modules/mall/member/database/migrations/0101_member_engagement.sql'))
        expect(sql).toContain('CREATE TABLE IF NOT EXISTS cbos.member_checkin_log')
        expect(sql).toContain('CONSTRAINT uq_member_checkin_date UNIQUE (tenant_id, customer_id, checkin_date)')
        expect(sql).toContain('ALTER TABLE cbos.member_checkin_log FORCE ROW LEVEL SECURITY')
        for (const signature of [
            'member_checkin(bigint, bigint, text)',
            'member_point_expire(bigint, integer)',
            'member_level_get(bigint, bigint)',
        ]) {
            expect(sql).toContain(`'${signature}'`)
        }
        expect(sql).toContain("EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC', fn)")
        expect(sql).toContain('v_reward := CASE WHEN v_streak >= 7 THEN 50 WHEN v_streak >= 3 THEN 20 ELSE 10 END;')
        expect(sql).toContain("'expire:' || v_row.id::text")
        expect(sql).toContain('ORDER BY l.threshold DESC, l.sort ASC, l.id ASC LIMIT 1')
    })
})

describe('会员互动接口与路由', () => {
    it('字段校验拒绝非法日期、顾客与过期批次上限', () => {
        expect(memberCheckinSchema.safeParse({ customerId: 1 }).success).toBe(true)
        expect(memberCheckinSchema.safeParse({ customerId: 1, checkinDate: '2026-12-26' }).success).toBe(true)
        expect(memberCheckinSchema.safeParse({ customerId: 1, checkinDate: '2026/12/26' }).success).toBe(false)
        expect(memberLevelGetSchema.safeParse({ customerId: 0 }).success).toBe(false)
        expect(memberPointExpireSchema.safeParse({ limit: 501 }).success).toBe(false)
        expect(memberPointExpireSchema.safeParse({}).success).toBe(true)
    })

    it('契约端点与路径一致，装配 20 条端点且新端点守卫独立', () => {
        expect(MemberEndpoint.MEMBERS_LEVEL_GET).toBe(`/member${MEMBER_PATHS.membersLevelGet}`)
        expect(MemberEndpoint.INTERNAL_CHECKIN).toBe(`/member${MEMBER_PATHS.internalCheckin}`)
        expect(MemberEndpoint.INTERNAL_POINT_EXPIRE).toBe(`/member${MEMBER_PATHS.internalPointExpire}`)
        const routes = buildRoutes({} as MemberRpc)
        expect(routes).toHaveLength(20)
        for (const path of [
            MEMBER_PATHS.membersLevelGet,
            MEMBER_PATHS.internalCheckin,
            MEMBER_PATHS.internalPointExpire,
        ]) {
            expect(routes.find((item) => item.path === path)?.guards?.length).toBe(5)
        }
    })

    it('签到与过期扫描处理器透传租户与参数，非法入参归一为 400', async () => {
        const rpc = {} as MemberRpc
        let checkin: { tenantId: number; customerId: number; date: string | null } | null = null
        let expire: { tenantId: number; limit: number } | null = null
        rpc.memberCheckin = async (tenantId, customerId, checkinDate) => {
            checkin = { tenantId, customerId, date: checkinDate }
            return { checkinDate: checkinDate ?? '2026-12-26', streakDays: 1, rewardPoints: 10, isIdempotent: false }
        }
        rpc.memberPointExpire = async (tenantId, limit) => {
            expire = { tenantId, limit }
            return { expiredCount: 0, expiredPoints: 0 }
        }
        const routes = buildRoutes(rpc)
        const checkinRoute = routes.find((item) => item.path === MEMBER_PATHS.internalCheckin)
        const expireRoute = routes.find((item) => item.path === MEMBER_PATHS.internalPointExpire)
        if (checkinRoute === undefined || expireRoute === undefined) throw new Error('缺少互动路由')
        const first = await checkinRoute.handler(makeCtx(JSON.stringify({ customerId: 3, checkinDate: '2026-12-26' })))
        expect(first.status).toBe(200)
        expect(checkin).toEqual({ tenantId: 1, customerId: 3, date: '2026-12-26' })
        const second = await expireRoute.handler(makeCtx('{}'))
        expect(second.status).toBe(200)
        expect(expire).toEqual({ tenantId: 1, limit: 100 })
        await expect(checkinRoute.handler(makeCtx('{"customerId":0}'))).rejects.toMatchObject({ status: 400 })
    })
})
