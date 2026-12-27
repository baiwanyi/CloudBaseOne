/**
 * 积分计费模块声明：启用后在后台注册积分计费页面，页面由约定式扫描自动发现。
 * 复用约定：模块声明经 defineModule 校验名称，菜单分组与 seeds/0013_credit_menu_seed.sql 一致。
 * 关键约束：模块名 credit 与目录名一致；页面权限码统一取 credit.contracts.ts。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'credit',
    group: { key: 'credit', title: '积分', order: 52 },
} satisfies ModuleDefinition)
