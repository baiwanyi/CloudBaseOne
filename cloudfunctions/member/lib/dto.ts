/**
 * 会员输出 DTO 组装：把 RPC 原始主体行转换为脱敏契约项。
 * 复用约定：DTO 类型取自 modules/member/member.contracts；云函数只做白名单字段挑选。
 * 关键约束：输出不得包含完整 openid 与手机号密文，openid 仅保留前 4 后 4 位。
 */
import type { MemberItem, MemberStatus } from '../../../modules/member/member.contracts'
import type { MemberCustomerRow } from './rpc'

/** 脱敏 openid：长度不足 9 位整体掩码，其余保留前 4 后 4 位 */
export function maskOpenid(openid: string): string {
    if (openid.length <= 8) return '***'
    return `${openid.slice(0, 4)}***${openid.slice(-4)}`
}

/** 会员主体行 → 对外会员项（丢弃完整 openid 与 phone） */
export function toMemberItem(row: MemberCustomerRow): MemberItem {
    const status: MemberStatus = row.status === 0 ? 0 : 1
    return {
        id: row.id,
        openidMasked: maskOpenid(row.openid),
        unionId: row.unionId,
        nickname: row.nickname,
        avatar: row.avatar,
        birthday: row.birthday,
        status,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
    }
}
