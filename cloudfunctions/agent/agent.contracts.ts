/**
 * 代理商体系契约：声明代理商商品范围与佣金比例的共享 DTO 与端点常量。
 * 复用约定：本模块只含类型与常量，端点路径含 /agent 网关前缀；由 cloudfunctions/agent 与 modules/mall/mall/agent 共用。
 * 关键约束：范围类型 1=分类 2=品牌 3=编码商品；佣金比例介于 0 与 1 之间。
 */

/** 代理商体系端点相对路径 */
export const AgentEndpoint = {
    SCOPES_LIST: '/agent/scopes/list',
    SCOPES_UPSERT: '/agent/scopes/upsert',
    SCOPES_DELETE: '/agent/scopes/delete',
} as const

/** 代理商体系权限码 */
export const AgentPermission = {
    READ: 'agent:read',
    UPDATE: 'agent:update',
} as const

export type AgentEndpointValue = (typeof AgentEndpoint)[keyof typeof AgentEndpoint]

/** 代理商商品范围类型：1=分类 2=品牌 3=编码商品 */
export type AgentScopeType = 1 | 2 | 3

/** 代理商商品范围项 */
export interface AgentScopeItem {
    id: number
    agentId: number
    type: AgentScopeType
    refId: number | null
    refCode: string | null
    commissionRate: string
    createdAt: string
    updatedAt: string
}

/** 代理商商品范围写入入参 */
export interface AgentScopeUpsertInput {
    id?: number
    agentId: number
    type: AgentScopeType
    refId?: number | null
    refCode?: string | null
    commissionRate?: number
}

/** 对外公开只读端点：供小程序展示代理商可见商品范围（不含佣金率） */
export const AgentPublicEndpoint = {
    SCOPES: '/agent/public/scopes',
} as const

/** 公开代理商商品范围 */
export interface PublicAgentScopeItem {
    id: number
    type: AgentScopeType
    refId: number | null
    refCode: string | null
}
