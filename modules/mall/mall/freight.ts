/**
 * 商城运费计算：按运费规则与商品金额计算应付运费（整数分）。
 * 复用约定：前端展示与结算服务端重算共用同一纯函数；输入输出均为整数分，不依赖运行时环境。
 * 关键约束：按地区计价时地区缺失或不在列表返回 null（不可配送）；达到免运费门槛返回 0；非法金额返回 null。
 */
import type { MallFreightRule } from '../../../cloudfunctions/product/mall.contracts'

export interface FreightCalcInput {
    readonly goodsAmountCents: number
    readonly region?: string | null
}

export function calculateFreightCents(rule: MallFreightRule, input: FreightCalcInput): number | null {
    if (!Number.isSafeInteger(input.goodsAmountCents) || input.goodsAmountCents < 0) return null
    const kind = rule.kind ?? 'FIXED'
    if (kind === 'REGION') {
        const regions = rule.regions ?? []
        const region = (input.region ?? '').trim()
        if (regions.length === 0 || region.length === 0 || !regions.includes(region)) return null
    }
    const base = rule.baseFeeCents ?? 0
    if (!Number.isSafeInteger(base) || base < 0) return null
    const threshold = rule.freeThresholdCents
    if (threshold !== undefined && threshold > 0 && input.goodsAmountCents >= threshold) return 0
    return base
}
