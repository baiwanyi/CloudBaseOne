/**
 * 代理商体系模块声明：启用后在后台注册代理商菜单分组，页面由约定式扫描自动发现。
 * 复用约定：模块名 agent 与目录名一致，菜单分组与 seeds/0005_agent_menu_seed.sql 一致。
 * 关键约束：写操作由后端 agent:update 权限守卫校验。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'agent',
    group: { key: 'agent', title: '代理商', order: 40 },
} satisfies ModuleDefinition)
