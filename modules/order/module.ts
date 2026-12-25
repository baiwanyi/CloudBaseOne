/**
 * 订单履约模块声明：启用后在后台注册订单菜单分组，页面由约定式扫描自动发现。
 * 复用约定：模块名 order 与目录名一致，菜单分组与 seeds/0006_order_menu_seed.sql 一致。
 * 关键约束：订单写操作由后端 order:update 权限守卫校验。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'order',
    group: { key: 'order', title: '订单', order: 45 },
} satisfies ModuleDefinition)
