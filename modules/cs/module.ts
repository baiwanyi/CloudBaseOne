/**
 * 智能客服模块声明：启用后在后台注册客服菜单分组，页面由约定式扫描自动发现。
 * 复用约定：模块名 cs 与目录名一致，菜单分组与 database/seeds/0001_cs_menu_seed.sql 一致。
 * 关键约束：客服管理读操作由后端 notify:read 权限守卫校验。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'cs',
    group: { key: 'cs', title: '智能客服', order: 56 },
} satisfies ModuleDefinition)
