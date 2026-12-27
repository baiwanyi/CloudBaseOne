/**
 * 支付体系模块声明：启用后在后台注册支付退款菜单分组，页面由约定式扫描自动发现。
 * 复用约定：模块名 payment 与目录名一致，菜单分组与 seeds/0002_payment_menu_seed.sql 一致。
 * 关键约束：写操作由后端 payment:update 守卫校验；前端不持有任何支付凭证。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'payment',
    group: { key: 'payment', title: '支付退款', order: 50 },
} satisfies ModuleDefinition)
