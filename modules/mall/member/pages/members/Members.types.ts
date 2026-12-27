/**
 * 会员页面类型与展示字典：定义账本视图联合、流水类型标签与时间格式化。
 * 复用约定：状态与账本字典取自 member.contracts，金额展示复用整数分格式化工具。
 * 关键约束：时间戳为 RPC 返回的 epoch 毫秒，仅在本页做本地化展示。
 */
import { formatCentsToYuan } from '@packages/fn/amount'
import type {
    MemberGrowthLedgerItem,
    MemberGrowthType,
    MemberLedgerListResult,
    MemberPointLedgerItem,
    MemberPointType,
    MemberWalletLedgerItem,
    MemberWalletType,
} from '../../../../../cloudfunctions/member/member.contracts'

/** 当前账本视图：按 kind 收窄结果类型，避免三种流水字段混用 */
export type MemberLedgerView =
    | { kind: 'growth'; result: MemberLedgerListResult<MemberGrowthLedgerItem> }
    | { kind: 'point'; result: MemberLedgerListResult<MemberPointLedgerItem> }
    | { kind: 'wallet'; result: MemberLedgerListResult<MemberWalletLedgerItem> }

export const MEMBER_GROWTH_TYPE_LABELS: Readonly<Record<MemberGrowthType, string>> = {
    EARN: '获取',
    REFUND_REVERSE: '退款扣回',
    ADJUST: '人工调整',
}

export const MEMBER_POINT_TYPE_LABELS: Readonly<Record<MemberPointType, string>> = {
    EARN: '获取',
    USE: '抵现',
    EXPIRE: '过期',
    REFUND_REVERSE: '退款扣回',
    ADJUST: '人工调整',
}

export const MEMBER_WALLET_TYPE_LABELS: Readonly<Record<MemberWalletType, string>> = {
    RECHARGE: '充值',
    CONSUME: '消费',
    REFUND: '退款',
    BONUS: '赠送',
    ADJUST: '人工调整',
    REVERSE: '冲正',
}

/** 格式化 epoch 毫秒为本地时间文本 */
export function formatEpochMs(value: number | null): string {
    if (value === null) return '-'
    return new Date(value).toLocaleString('zh-CN', { hour12: false })
}

/** 格式化带符号整数分变动：负数以负号前缀展示，绝对值经整数分格式化 */
export function formatSignedCents(cents: number): string {
    return `${cents < 0 ? '-' : ''}¥${formatCentsToYuan(Math.abs(cents))}`
}
