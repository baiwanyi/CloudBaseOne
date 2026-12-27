/**
 * 经营看板模块声明：启用后在后台注册经营看板菜单分组，页面由约定式扫描自动发现。
 * 复用约定：模块名 dashboard 与目录名一致，菜单分组与 seeds/0001_dashboard_menu_seed.sql 一致。
 * 关键约束：看板读操作由后端 dashboard:read 权限守卫校验。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'dashboard',
    group: { key: 'dashboard', title: '经营分析', order: 60 },
} satisfies ModuleDefinition)
