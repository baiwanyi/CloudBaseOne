/**
 * 营销活动契约：声明活动管理端点、内部优惠重算端点与叠加明细 DTO。
 * 复用约定：本模块只含类型与常量，端点路径含 /marketing 网关前缀；由 cloudfunctions/marketing 与 Web 端共用。
 * 关键约束：金额整数分，折扣用千分比整数 discountRateMilli；抵扣金额一律服务端重算，不接受前端传入金额。
 */

/** 营销端点相对路径 */
export const MarketingEndpoint = {
    PROMOTION_LIST: '/marketing/promotion/list',
    PROMOTION_UPSERT: '/marketing/promotion/upsert',
    INTERNAL_PROMOTION_CALC: '/marketing/internal/promotion/calc',
    INTERNAL_PROMOTION_APPLY: '/marketing/internal/promotion/apply',
    PUBLIC_SCENE_VISIT: '/marketing/public/scene/visit',
    PUBLIC_QUOTE_GET: '/marketing/public/quote/get',
    PUBLIC_MERCHANT_PROFILE: '/marketing/public/merchant/profile',
    SCENE_STATS: '/marketing/scene/stats',
    SCENE_CODES: '/marketing/scene/codes',
    AGENT_LEVELS: '/marketing/agent/levels',
    AGENTS: '/marketing/agents',
    AGENT_COMMISSION_APPLY: '/marketing/agent/commission/apply',
    AGENT_WITHDRAW_AUDIT: '/marketing/agent/withdraw/audit',
    COLLECTIONS: '/marketing/collections',
    COLLECTION_PARTICIPANTS: '/marketing/collections/participants',
    QUOTES_UPSERT: '/marketing/quotes/upsert',
    AGENT_LEVELS_LIST: '/marketing/agent/levels/list',
    AGENTS_LIST: '/marketing/agents/list',
    AGENT_WITHDRAW_LIST: '/marketing/agent/withdraw/list',
    COLLECTIONS_LIST: '/marketing/collections/list',
} as const

/** 营销权限码 */
export const MarketingPermission = {
    READ: 'promotion:read',
    MANAGE: 'promotion:manage',
} as const

/** 活动类型 */
export type PromotionType = 'FULL_REDUCTION' | 'FULL_DISCOUNT' | 'FREE_SHIPPING' | 'RECHARGE_GIFT'

/** 活动状态：草稿 / 排期 / 生效 / 已结束 / 停用 */
export type PromotionStatus = 0 | 1 | 2 | 3 | 4

/** 活动规则白名单：全为整数，金额单位分，折扣单位千分比 */
export interface PromotionRules {
    minAmountCents?: number
    minQuantity?: number
    discountCents?: number
    discountRateMilli?: number
    giftAmountCents?: number
}

/** 活动项 */
export interface PromotionActivityItem {
    id: number
    type: PromotionType
    name: string
    rules: PromotionRules
    startAt: string
    endAt: string
    status: PromotionStatus
    priority: number
    hitCount: number
    discountTotalCents: number
}

/** 活动列表查询与结果 */
export interface PromotionListInput {
    page?: number
    pageSize?: number
}

export interface PromotionListResult {
    items: PromotionActivityItem[]
    total: number
    page: number
    pageSize: number
}

/** 活动保存入参 */
export interface PromotionUpsertInput {
    id?: number
    type: PromotionType
    name: string
    rules: PromotionRules
    startAt: string
    endAt: string
    status?: PromotionStatus
    priority?: number
}

/** 命中活动明细 */
export interface PromotionHitItem {
    activityId: number
    name: string
    type: PromotionType
    discountCents: number
}

/** 优惠叠加重算入参 */
export interface PromotionCalcInput {
    orderId?: number
    goodsAmountCents: number
    quantity?: number
    freightFeeCents?: number
    couponDiscountCents?: number
    pointRedeemCents?: number
    employeeDiscountRateMilli?: number
    roundCents?: number
}

/** 优惠叠加重算结果：按固定顺序给出各项抵扣与应付金额 */
export interface PromotionCalcResult {
    goodsAmountCents: number
    activityDiscountCents: number
    couponDiscountCents: number
    pointDiscountCents: number
    employeeDiscountCents: number
    roundCents: number
    freightFeeCents: number
    freightWaived: boolean
    payableAmountCents: number
    hitActivities: PromotionHitItem[]
    isIdempotent?: boolean
}
