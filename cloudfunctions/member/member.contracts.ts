/**
 * 会员体系契约：声明会员端点常量、权限码、三条独立账本 DTO 与内部账本写入入参。
 * 复用约定：本模块只含类型与常量，端点路径含 /member 网关前缀；由 cloudfunctions/member 与 modules/mall/member 共用。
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
    MEMBERS_LEVEL_GET: '/member/members/level/get',
    INTERNAL_CHECKIN: '/member/internal/checkin',
    INTERNAL_POINT_EXPIRE: '/member/internal/point/expire',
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

/** 优惠券端点：管理面走会话权限，内部面走内部管理密钥 */
export const CouponEndpoint = {
    TEMPLATE_LIST: '/member/coupon/template/list',
    TEMPLATE_UPSERT: '/member/coupon/template/upsert',
    ISSUE: '/member/coupon/issue',
    STATS: '/member/coupon/stats',
    MY_LIST: '/member/coupon/my/list',
    INTERNAL_RECEIVE: '/member/internal/coupon/receive',
    INTERNAL_USE: '/member/internal/coupon/use',
    INTERNAL_REFUND: '/member/internal/coupon/refund',
    INTERNAL_EXPIRE: '/member/internal/coupon/expire',
} as const

/** 优惠券权限码 */
export const CouponPermission = {
    READ: 'coupon:read',
    MANAGE: 'coupon:manage',
} as const

/** 券模板类型 */
export type CouponTemplateType = 'FULL_REDUCTION' | 'DISCOUNT' | 'NEWCOMER' | 'FREIGHT'

/** 券模板状态：草稿 / 生效 / 已过期 / 停用 */
export type CouponTemplateStatus = 0 | 1 | 2 | 3

/** 用户券状态 */
export type UserCouponStatus = 'UNUSED' | 'USED' | 'REFUNDED' | 'EXPIRED'

/** 券模板输入：金额整数分，discountRate 为唯一数值比例 */
export interface CouponTemplateInput {
    id?: number
    type: CouponTemplateType
    name: string
    valueCents?: number
    discountRate?: string
    minAmountCents?: number
    totalCount: number
    perUserLimit?: number
    startAt: string
    endAt: string
    sceneCode?: string | null
    status?: CouponTemplateStatus
}

/** 券模板项 */
export interface CouponTemplateItem {
    id: number
    type: CouponTemplateType
    name: string
    valueCents: number
    discountRate: string
    minAmountCents: number
    totalCount: number
    remainCount: number
    perUserLimit: number
    startAt: string
    endAt: string
    sceneCode: string | null
    status: CouponTemplateStatus
    receivedCount: number
    usedCount: number
    createdAt: string
}

/** 券模板列表结果 */
export interface CouponTemplateListResult {
    items: CouponTemplateItem[]
    total: number
    page: number
    pageSize: number
}

/** 券发放/领取入参 */
export interface CouponGrantInput {
    templateId: number
    customerId: number
    receiveBatch?: string
    sceneCode?: string | null
}

/** 券发放/领取结果 */
export interface CouponGrantResult {
    id: number
    code: string
    status: UserCouponStatus
    isIdempotent: boolean
}

/** 券核销入参：抵扣金额由服务端重算 */
export interface CouponUseInput {
    userCouponId: number
    customerId: number
    orderId: number
    goodsAmountCents: number
    sceneCode?: string | null
}

/** 券核销结果 */
export interface CouponUseResult {
    couponId: number
    templateId?: number
    type?: CouponTemplateType
    orderId: number
    discountCents: number
    freightWaived?: boolean
    isIdempotent: boolean
}

/** 券退款回退入参 */
export interface CouponRefundInput {
    userCouponId: number
    orderId: number
}

/** 券退款回退结果 */
export interface CouponRefundResult {
    couponId: number
    status: UserCouponStatus
    isIdempotent: boolean
}

/** 券过期扫描结果 */
export interface CouponExpireResult {
    expiredCount: number
    couponIds: number[]
}

/** 券统计结果 */
export interface CouponStatsResult {
    totalReceived: number
    totalUsed: number
    totalRefunded: number
    totalExpired: number
    templates: Array<{
        templateId: number
        name: string
        received: number
        used: number
        refunded: number
        expired: number
    }>
}

/** 我的券列表查询与结果 */
export interface CouponMyListInput {
    customerId: number
    status?: UserCouponStatus
    page?: number
    pageSize?: number
}

export interface CouponMyListItem {
    id: number
    templateId: number
    name: string
    type: CouponTemplateType
    code: string
    status: UserCouponStatus
    orderId: number | null
    valueCents: number
    discountRate: string
    minAmountCents: number
    sceneCode: string | null
    receivedAt: string
    expireAt: string
}

export interface CouponMyListResult {
    items: CouponMyListItem[]
    total: number
    page: number
    pageSize: number
}

/** 签到结果与等级权益摘要 */
export interface MemberCheckinResult {
    checkinDate: string
    streakDays: number
    rewardPoints: number
    isIdempotent: boolean
}

export interface MemberPointExpireResult {
    expiredCount: number
    expiredPoints: number
}

export interface MemberLevelInfo {
    growthAmount: number
    levelCode: string | null
    levelName: string | null
    discountRate: string | null
    pointRate: string | null
    checkinStreak: number
    lastCheckinDate: string | null
}
