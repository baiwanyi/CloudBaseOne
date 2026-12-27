/**
 * 代理商商品范围页面类型：定义表单数据与范围类型中文标签。
 * 复用约定：字段与契约 AgentScopeUpsertInput 对齐，范围类型 1=分类 2=品牌 3=编码商品。
 * 关键约束：表单内不保存范围 ID，编辑目标由弹窗状态单独管理。
 */
import type { AgentScopeType } from '../../../../../cloudfunctions/agent/agent.contracts'

/** 代理商商品范围类型中文标签 */
export const SCOPE_TYPE_LABELS: Readonly<Record<AgentScopeType, string>> = {
    1: '分类',
    2: '品牌',
    3: '编码商品',
}

/** 代理商商品范围表单数据 */
export interface AgentScopeFormData {
    agentId: number | null
    type: AgentScopeType
    refId: number | null
    refCode: string
    commissionRate: number
}

/** 代理商商品范围表单默认值 */
export const INITIAL_AGENT_SCOPE_FORM: AgentScopeFormData = {
    agentId: null,
    type: 1,
    refId: null,
    refCode: '',
    commissionRate: 0,
}
