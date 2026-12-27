/**
 * 对账差异页路由元数据：路径由约定式扫描按目录推导为 /payment/reconciliation。
 * 复用约定：权限码取本模块契约，分组与 seeds/0002_payment_menu_seed.sql 一致。
 * 关键约束：无权限会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { PaymentPermission } from '../../../../../cloudfunctions/payment/payment.contracts'

export default {
    title: '对账差异',
    group: 'payment',
    permission: PaymentPermission.READ,
    menuOrder: 30,
    isMenu: true,
} satisfies PageMeta
