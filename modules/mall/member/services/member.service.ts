/**
 * 会员模块服务层：封装会员列表、详情与三账本流水的会话鉴权调用。
 * 复用约定：统一经 @apps/utils 的 requestWithTenant 访问 /member 端点，响应已由 V4 包络解包为业务数据。
 * 关键约束：所有请求携带 CloudBase Auth Bearer，租户由服务端身份推导；本层不维护认证状态。
 */
import { requestWithTenant } from '@apps/utils'
import type {
    MemberDetail,
    MemberLedgerListInput,
    MemberLedgerListResult,
    MemberListInput,
    MemberListResult,
} from '../../../../cloudfunctions/member/member.contracts'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/member', path, Object.fromEntries(Object.entries(body)))
}

export const memberService = {
    listMembers: (input: MemberListInput): Promise<MemberListResult> => call('/members/list', input),
    getMember: (id: number): Promise<MemberDetail> => call('/members/get', { id }),
    listLedger: <TItem>(input: MemberLedgerListInput): Promise<MemberLedgerListResult<TItem>> =>
        call('/members/ledger/list', input),
}
