/**
 * 会员体系模块声明：启用后在后台注册会员菜单分组，页面由约定式扫描自动发现。
 * 复用约定：模块声明经 defineModule 校验名称，菜单分组与 seeds/0007_member_menu_seed.sql 一致。
 * 关键约束：模块名 member 与目录名一致；启停由 cloudbaseone.config.ts 的 enabledModules 决定。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'member',
    group: { key: 'member', title: '会员', order: 30 },
} satisfies ModuleDefinition)
