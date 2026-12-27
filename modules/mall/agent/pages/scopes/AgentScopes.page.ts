/**
 * 代理商商品范围页路由元数据：路径由约定式扫描按目录推导为 /agent/scopes。
 * 复用约定：权限码取本模块 agent.contracts.ts，分组与 seeds/0005_agent_menu_seed.sql 一致。
 * 关键约束：无权限会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { AgentPermission } from '../../../../../cloudfunctions/agent/agent.contracts'

export default {
    title: '代理商商品范围',
    group: 'agent',
    permission: AgentPermission.READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
