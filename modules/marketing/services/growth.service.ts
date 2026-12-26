/**
 * 场景代理与接龙服务端点：封装场景统计、代理商与提现审核、接龙活动查询。
 * 复用约定：经 @apps/utils 的 requestWithTenant 访问 /marketing 管理端点，响应已由 V4 包络解包。
 * 关键约束：审核操作人由服务端会话推导，本服务不维护认证状态。
 */
import { requestWithTenant } from '@apps/utils'

function call<TData>(path: string, body: object = {}): Promise<TData> {
    return requestWithTenant<TData>('/marketing', path, Object.fromEntries(Object.entries(body)))
}

export interface GrowthListResult<TItem> {
    items: TItem[]
    total: number
    page: number
    pageSize: number
}

export interface SceneStatItem {
    statDate: string
    sceneCode: string
    visitCount: number
    orderCount: number
    amountCents: number
}

export interface AgentItem {
    id: number
    agentNo: string
    name: string
    levelId: number | null
    status: number
}

export interface WithdrawItem {
    id: number
    agentId: number
    agentNo: string
    agentName: string
    amountCents: number
    status: 0 | 1 | 2
    applyBy: string | null
    auditBy: string | null
    createdAt: string
}

export interface CollectionItem {
    id: number
    title: string
    targetAmountCents: number
    collectedCents: number
    status: 0 | 1 | 2
}

export const growthService = {
    sceneStats: (): Promise<{ items: SceneStatItem[] }> => call('/marketing/scene/stats', {}),
    agentLevels: (): Promise<{ items: Array<{ id: number; code: string; name: string; commissionRateMilli: number }> }> =>
        call('/marketing/agent/levels/list', {}),
    agents: (): Promise<{ items: AgentItem[] }> => call('/marketing/agents/list', {}),
    withdraws: (): Promise<GrowthListResult<WithdrawItem>> => call('/marketing/agent/withdraw/list', {}),
    auditWithdraw: (input: { id: number; approved: boolean }): Promise<{ id: number; status: number }> =>
        call('/marketing/agent/withdraw/audit', input),
    collections: (): Promise<{ items: CollectionItem[] }> => call('/marketing/collections/list', {}),
}
