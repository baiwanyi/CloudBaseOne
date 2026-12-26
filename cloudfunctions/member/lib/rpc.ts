/**
 * 会员 RPC 端口：把会员域的 PostgREST 函数封装为类型化调用。
 * 复用约定：经 CloudBaseApp RDB 调用 public 下 SECURITY DEFINER 函数，与 product/order 同构；
 * 写入错误转 MemberRequestError，账本不足/不存在映射到 422/404。
 * 关键约束：全部调用参数化传参、不拼接 SQL；RDB 显式使用 GATEWAY 接入模式；
 * 写函数返回 {ok, data|code} 并在此统一解包，返回结构异常只回固定服务不可用文案。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { MEMBER_MESSAGES, MemberRequestError } from './response'
import type {
    CouponExpireResult,
    CouponGrantInput,
    CouponGrantResult,
    CouponMyListInput,
    CouponMyListResult,
    CouponRefundInput,
    CouponRefundResult,
    CouponStatsResult,
    CouponTemplateInput,
    CouponTemplateListResult,
    CouponUseInput,
    CouponUseResult,
    MemberApplyResult,
    MemberCheckinResult,
    MemberLevelInfo,
    MemberPointExpireResult,
    MemberBalance,
    MemberGrowthApplyInput,
    MemberLedgerKind,
    MemberPointApplyInput,
    MemberWalletApplyInput,
} from '../../../modules/member/member.contracts'
import type { MemberFunctionConfig } from './config'

const WRITE_ERRORS: Readonly<Record<string, readonly [number, string, string]>> = {
    INVALID_OPENID: [400, 'PARAMS_INVALID', 'openid 不合法'],
    INVALID_STATUS: [400, 'PARAMS_INVALID', '会员状态不合法'],
    INVALID_BIRTHDAY: [400, 'PARAMS_INVALID', '出生日期不合法'],
    INVALID_TYPE: [400, 'PARAMS_INVALID', '账本类型不合法'],
    INVALID_AMOUNT: [400, 'PARAMS_INVALID', '变动金额不合法'],
    CUSTOMER_NOT_FOUND: [404, 'NOT_FOUND', MEMBER_MESSAGES.notFound],
    INSUFFICIENT: [422, 'INSUFFICIENT', '成长值或积分余额不足'],
    INSUFFICIENT_BALANCE: [422, 'INSUFFICIENT_BALANCE', '储值余额不足'],
    NOT_FOUND: [404, 'NOT_FOUND', MEMBER_MESSAGES.notFound],
    FORBIDDEN: [403, 'FORBIDDEN', '操作权限不足'],
    CONFLICT: [409, 'CONFLICT', '资源状态冲突'],
    COUPON_NOT_ACTIVE: [409, 'COUPON_NOT_ACTIVE', '券模板未生效或已过期'],
    COUPON_UNAVAILABLE: [409, 'COUPON_UNAVAILABLE', '券已使用或已过期'],
    SCENE_MISMATCH: [400, 'SCENE_MISMATCH', '场景券与当前场景不匹配'],
    THRESHOLD_NOT_MET: [422, 'THRESHOLD_NOT_MET', '未达到券使用门槛'],
    LIMIT_EXCEEDED: [409, 'LIMIT_EXCEEDED', '领取数量已达上限或库存不足'],
}

/** 会员主体原始行：openid 为完整值，仅限云函数内部使用，输出前必须脱敏 */
export interface MemberCustomerRow {
    id: number
    openid: string
    unionId: string | null
    nickname: string
    avatar: string | null
    phone: string | null
    birthday: string | null
    status: number
    createdAt: number
    updatedAt: number
}

/** 把 RPC 返回的会员主体 JSON 收窄为类型化行，字段缺失或类型不符返回 null */
function toCustomerRow(value: unknown): MemberCustomerRow | null {
    if (!isRecord(value)) return null
    const id = value['id']
    const openid = value['openid']
    const status = value['status']
    const createdAt = value['createdAt']
    const updatedAt = value['updatedAt']
    if (
        typeof id !== 'number' ||
        typeof openid !== 'string' ||
        typeof status !== 'number' ||
        typeof createdAt !== 'number' ||
        typeof updatedAt !== 'number'
    ) {
        return null
    }
    return {
        id,
        openid,
        unionId: typeof value['unionId'] === 'string' ? value['unionId'] : null,
        nickname: typeof value['nickname'] === 'string' ? value['nickname'] : '',
        avatar: typeof value['avatar'] === 'string' ? value['avatar'] : null,
        phone: typeof value['phone'] === 'string' ? value['phone'] : null,
        birthday: typeof value['birthday'] === 'string' ? value['birthday'] : null,
        status,
        createdAt,
        updatedAt,
    }
}

/** 解包 RPC 写结果：ok 为真返回 data，否则按错误码抛业务错误 */
function expectWrite(value: unknown): Record<string, unknown> {
    if (!isRecord(value) || typeof value.ok !== 'boolean') {
        throw new Error('RPC 写入返回结构异常')
    }
    if (!value.ok) {
        const code = typeof value.code === 'string' && value.code.length > 0 ? value.code : 'VALIDATION'
        const mapped = WRITE_ERRORS[code] ?? [400, 'VALIDATION', '会员操作失败']
        throw new MemberRequestError(mapped[0], mapped[1], mapped[2])
    }
    return value
}

/** 把 RPC 返回的账本入账 JSON 收窄为 DTO（不直接透传 ok 字段） */
function toApplyResult(data: Record<string, unknown>): MemberApplyResult {
    const result: MemberApplyResult = {
        idempotent: data['idempotent'] === true,
        ledgerId: typeof data['ledgerId'] === 'number' ? data['ledgerId'] : 0,
    }
    for (const key of [
        'changeAmount',
        'beforeAmount',
        'afterAmount',
        'balanceCents',
        'bonusBalanceCents',
        'version',
    ] as const) {
        const value = data[key]
        if (typeof value === 'number') result[key] = value
    }
    return result
}

/** RPC 调用端口：生产由 CloudBase SDK 实现，测试注入内存实现 */
export interface MemberRpc {
    customerResolve(tenantId: number, openid: string): Promise<MemberCustomerRow | null>
    customerUpsert(tenantId: number, openid: string, payload: Record<string, unknown>): Promise<MemberCustomerRow>
    customerGet(tenantId: number, customerId: number): Promise<MemberCustomerRow | null>
    customerList(
        tenantId: number,
        keyword: string,
        limit: number,
        offset: number,
    ): Promise<{ total: number; list: MemberCustomerRow[] }>
    balanceGet(tenantId: number, customerId: number): Promise<MemberBalance>
    growthApply(tenantId: number, input: MemberGrowthApplyInput): Promise<MemberApplyResult>
    pointApply(tenantId: number, input: MemberPointApplyInput): Promise<MemberApplyResult>
    walletApply(tenantId: number, input: MemberWalletApplyInput): Promise<MemberApplyResult>
    ledgerList(
        tenantId: number,
        customerId: number,
        ledger: MemberLedgerKind,
        limit: number,
        offset: number,
    ): Promise<{ total: number; list: unknown[] }>
    couponTemplateList(tenantId: number, query: Record<string, unknown>): Promise<CouponTemplateListResult>
    couponTemplateUpsert(
        tenantId: number,
        input: CouponTemplateInput,
    ): Promise<{ id: number; name: string; status: number }>
    couponIssue(tenantId: number, input: CouponGrantInput): Promise<CouponGrantResult>
    couponReceive(tenantId: number, input: CouponGrantInput): Promise<CouponGrantResult>
    couponUse(tenantId: number, input: CouponUseInput): Promise<CouponUseResult>
    couponRefund(tenantId: number, input: CouponRefundInput): Promise<CouponRefundResult>
    couponExpire(tenantId: number, limit: number): Promise<CouponExpireResult>
    couponStats(tenantId: number): Promise<CouponStatsResult>
    couponMyList(tenantId: number, input: CouponMyListInput): Promise<CouponMyListResult>
    memberLevelGet(tenantId: number, customerId: number): Promise<MemberLevelInfo>
    memberCheckin(tenantId: number, customerId: number, checkinDate: string | null): Promise<MemberCheckinResult>
    memberPointExpire(tenantId: number, limit: number): Promise<MemberPointExpireResult>
}

/** 构造基于 CloudBase RDB 的 RPC 实现 */
export function createCloudBaseRpc(config: MemberFunctionConfig): MemberRpc {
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
        try {
            const response = await getRdb().rpc<unknown>(fn, args)
            if (response.error !== null) {
                const message = response.error.message.length > 0 ? response.error.message : `RPC ${fn} 调用失败`
                throw new Error(message)
            }
            return response.data
        } catch (error) {
            console.info(
                JSON.stringify({
                    '[Member]': 'rpc_failed',
                    rpc: fn,
                    reason: error instanceof Error ? error.message.slice(0, 120) : 'unknown',
                }),
            )
            throw new MemberRequestError(503, 'SERVICE_UNAVAILABLE', MEMBER_MESSAGES.ledgerFailed)
        }
    }
    const read = async <T>(fn: string, args: Record<string, unknown>): Promise<T> => {
        const value = await call(fn, args)
        if (value === null || value === undefined) throw new Error(`RPC ${fn} 返回空结果`)
        return value as T
    }
    const write = async (fn: string, args: Record<string, unknown>): Promise<Record<string, unknown>> =>
        expectWrite(await call(fn, args))
    const writeCoupon = async <TData>(fn: string, args: Record<string, unknown>): Promise<TData> => {
        const value = await write(fn, args)
        return value['data'] as TData
    }

    return {
        customerResolve: async (tenantId, openid) =>
            toCustomerRow(
                await call('member_customer_resolve', {
                    p_tenant_id: tenantId,
                    p_openid: openid,
                }),
            ),
        customerUpsert: async (tenantId, openid, payload) => {
            const data = await write('member_customer_upsert', {
                p_tenant_id: tenantId,
                p_openid: openid,
                p_payload: payload,
            })
            const row = toCustomerRow(data.item)
            if (row === null) throw new Error('RPC 写入返回结构异常')
            return row
        },
        customerGet: async (tenantId, customerId) =>
            toCustomerRow(
                await call('member_customer_get', {
                    p_tenant_id: tenantId,
                    p_customer_id: customerId,
                }),
            ),
        customerList: (tenantId, keyword, limit, offset) =>
            read('member_customer_list', {
                p_tenant_id: tenantId,
                p_keyword: keyword,
                p_limit: limit,
                p_offset: offset,
            }),
        balanceGet: (tenantId, customerId) =>
            read<MemberBalance>('member_balance_get', {
                p_tenant_id: tenantId,
                p_customer_id: customerId,
            }),
        growthApply: async (tenantId, input) =>
            toApplyResult(
                await write('member_growth_apply', {
                    p_tenant_id: tenantId,
                    p_customer_id: input.customerId,
                    p_order_id: input.orderId ?? null,
                    p_type: input.type,
                    p_change_amount: input.changeAmount,
                    p_refund_no: input.refundNo ?? '',
                    p_operator: input.operator ?? '',
                }),
            ),
        pointApply: async (tenantId, input) =>
            toApplyResult(
                await write('member_point_apply', {
                    p_tenant_id: tenantId,
                    p_customer_id: input.customerId,
                    p_order_id: input.orderId ?? null,
                    p_type: input.type,
                    p_change_amount: input.changeAmount,
                    p_valid_until: input.validUntil ?? null,
                    p_refund_no: input.refundNo ?? '',
                    p_operator: input.operator ?? '',
                }),
            ),
        walletApply: async (tenantId, input) =>
            toApplyResult(
                await write('member_wallet_apply', {
                    p_tenant_id: tenantId,
                    p_customer_id: input.customerId,
                    p_order_id: input.orderId ?? null,
                    p_type: input.type,
                    p_amount_cents: input.amountCents ?? 0,
                    p_bonus_amount_cents: input.bonusAmountCents ?? 0,
                    p_refund_no: input.refundNo ?? '',
                    p_operator: input.operator ?? '',
                }),
            ),
        ledgerList: (tenantId, customerId, ledger, limit, offset) =>
            read('member_ledger_list', {
                p_tenant_id: tenantId,
                p_customer_id: customerId,
                p_ledger: ledger,
                p_limit: limit,
                p_offset: offset,
            }),
        couponTemplateList: (tenantId, query) =>
            read('coupon_template_list', { p_tenant_id: tenantId, p_query: query }),
        couponTemplateUpsert: (tenantId, input) =>
            writeCoupon('coupon_template_upsert', { p_tenant_id: tenantId, p_payload: input }),
        couponIssue: (tenantId, input) =>
            writeCoupon('coupon_issue', { p_tenant_id: tenantId, p_payload: input }),
        couponReceive: (tenantId, input) =>
            writeCoupon('coupon_receive', { p_tenant_id: tenantId, p_payload: input }),
        couponUse: (tenantId, input) =>
            writeCoupon('coupon_use', { p_tenant_id: tenantId, p_payload: input }),
        couponRefund: (tenantId, input) =>
            writeCoupon('coupon_refund', { p_tenant_id: tenantId, p_payload: input }),
        couponExpire: (tenantId, limit) =>
            writeCoupon('coupon_expire', { p_tenant_id: tenantId, p_limit: limit }),
        couponStats: (tenantId) => read('coupon_stats', { p_tenant_id: tenantId }),
        couponMyList: (tenantId, input) =>
            read('coupon_my_list', { p_tenant_id: tenantId, p_query: input }),
        memberLevelGet: (tenantId, customerId) =>
            writeCoupon('member_level_get', { p_tenant_id: tenantId, p_customer_id: customerId }),
        memberCheckin: (tenantId, customerId, checkinDate) =>
            writeCoupon('member_checkin', {
                p_tenant_id: tenantId,
                p_customer_id: customerId,
                p_checkin_date: checkinDate,
            }),
        memberPointExpire: (tenantId, limit) =>
            writeCoupon('member_point_expire', { p_tenant_id: tenantId, p_limit: limit }),
    }
}
