/**
 * 终端打印模块声明：启用后在后台注册打印管理菜单分组，页面由约定式扫描自动发现。
 * 复用约定：模块名 terminal 与目录名一致，菜单分组与 seeds/0001_print_menu_seed.sql 一致。
 * 关键约束：打印管理写操作由后端 product:update 权限守卫校验。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'terminal',
    group: { key: 'terminal', title: '终端打印', order: 58 },
} satisfies ModuleDefinition)
