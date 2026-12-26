/**
 * 会员体系契约：声明会员端点常量、权限码、三条独立账本 DTO 与内部账本写入入参。
 * 复用约定：本模块只含类型与常量，端点路径含 /member 网关前缀；由 cloudfunctions/member 与 modules/member 共用。
 * 关键约束：响应 DTO 不返回完整 openid 与内部账本键；金额一律整数分，积分/成长值为整数。
 */

/** 会员端点相对路径 */
export const MemberEndpoint = {
    MEMBERS_LIST: '/member/members/list',
    MEMBERS_GET: '/member/members/get',
    MEMBERS_LEDGER_LIST: '/member/members/ledger/list',
    INTERNAL_CUSTOMER_RESOLVE: '/member/internal/customer/resolve',
    INTERNAL_CUSTOMER_UPSERT: '/member/internal/customer/upsert',
    INTERNAL_GROWTH_APPLY: '/member/internal/growth/apply',
    INTERNAL_POINT_APPLY: '/member/internal/point/apply',
    INTERNAL_WALLET_APPLY: '/member/internal/wallet/apply',
} as const

export type MemberEndpointValue = (typeof MemberEndpoint)[keyof typeof MemberEndpoint]

/** 会员权限码 */
export const MemberPermission = {
    READ: 'member:read',
    UPDATE: 'member:update',
} as const

/** 会员状态 */
export type MemberStatus = 0 | 1

export const MEMBER_STATUS_LABELS: Readonly<Record<MemberStatus, string>> = {
    0: '已冻结',
    1: '正常',
}

/** 三条独立账本类型 */
export type MemberLedgerKind = 'growth' | 'point' | 'wallet'

export const MEMBER_LEDGER_KIND_LABELS: Readonly<Record<MemberLedgerKind, string>> = {
    growth: '成长值',
    point: '积分',
    wallet: '储值',
}

/** 成长值流水类型 */
export type MemberGrowthType = 'EARN' | 'REFUND_REVERSE' | 'ADJUST'

/** 积分流水类型 */
export type MemberPointType = 'EARN' | 'USE' | 'EXPIRE' | 'REFUND_REVERSE' | 'ADJUST'

/** 储值流水类型 */
export type MemberWalletType = 'RECHARGE' | 'CONSUME' | 'REFUND' | 'BONUS' | 'ADJUST' | 'REVERSE'

/** 会员列表项（openid 脱敏输出） */
export interface MemberItem {
    id: number
    openidMasked: string
    unionId: string | null
    nickname: string
    avatar: string | null
    birthday: string | null
    status: MemberStatus
    createdAt: number
    updatedAt: number
}

/** 会员三条账本余额汇总 */
export interface MemberBalance {
    growthAmount: number
    pointAmount: number
    balanceCents: number
    bonusBalanceCents: number
    walletVersion: number
}

/** 会员详情：主体 + 余额汇总 */
export interface MemberDetail {
    item: MemberItem
    balance: MemberBalance
}

/** 会员列表查询入参 */
export interface MemberListInput {
    keyword?: string
    page?: number
    pageSize?: number
}

/** 会员分页列表结果 */
export interface MemberListResult {
    items: MemberItem[]
    total: number
    page: number
    pageSize: number
}

/** 成长值流水项 */
export interface MemberGrowthLedgerItem {
    id: number
    orderId: number | null
    refundNo: string | null
    type: MemberGrowthType
    changeAmount: number
    beforeAmount: number
    afterAmount: number
    operator: string | null
    createdAt: number
}

/** 积分流水项 */
export interface MemberPointLedgerItem {
    id: number
    orderId: number | null
    refundNo: string | null
    type: MemberPointType
    changeAmount: number
    beforeAmount: number
    afterAmount: number
    validUntil: number | null
    operator: string | null
    createdAt: number
}

/** 储值流水项 */
export interface MemberWalletLedgerItem {
    id: number
    orderId: number | null
    refundNo: string | null
    type: MemberWalletType
    amountCents: number
    bonusAmountCents: number
    beforeBalanceCents: number
    afterBalanceCents: number
    beforeBonusCents: number
    afterBonusCents: number
    operator: string | null
    createdAt: number
}

/** 流水分页查询入参 */
export interface MemberLedgerListInput {
    customerId: number
    ledger: MemberLedgerKind
    page?: number
    pageSize?: number
}

/** 流水分页结果 */
export interface MemberLedgerListResult<TItem> {
    items: TItem[]
    total: number
    page: number
    pageSize: number
}

/** 内部建档/更新入参：phone 由调用方加密后传入 */
export interface MemberCustomerUpsertInput {
    openid: string
    unionId?: string | null
    nickname?: string
    avatar?: string | null
    phone?: string | null
    birthday?: string | null
    status?: MemberStatus
}

/** 内部成长值入账入参 */
export interface MemberGrowthApplyInput {
    customerId: number
    orderId?: number | null
    type: MemberGrowthType
    changeAmount: number
    refundNo?: string | null
    operator?: string | null
}

/** 内部积分入账入参 */
export interface MemberPointApplyInput {
    customerId: number
    orderId?: number | null
    type: MemberPointType
    changeAmount: number
    validUntil?: string | null
    refundNo?: string | null
    operator?: string | null
}

/** 内部储值入账入参：金额为有符号整数分 */
export interface MemberWalletApplyInput {
    customerId: number
    orderId?: number | null
    type: MemberWalletType
    amountCents?: number
    bonusAmountCents?: number
    refundNo?: string | null
    operator?: string | null
}

/** 内部账本入账结果：幂等命中返回原流水与历史余额 */
export interface MemberApplyResult {
    idempotent: boolean
    ledgerId: number
    changeAmount?: number
    beforeAmount?: number
    afterAmount?: number
    balanceCents?: number
    bonusBalanceCents?: number
    version?: number
}
