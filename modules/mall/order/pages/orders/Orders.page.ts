/**
 * 订单管理页路由元数据：路径由约定式扫描按目录推导为 /order/orders。
 * 复用约定：权限码取本模块契约，分组与 seeds/0006_order_menu_seed.sql 一致。
 * 关键约束：无权限会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { OrderPermission } from '../../../../../cloudfunctions/order/order.contracts'

export default {
    title: '订单管理',
    group: 'order',
    permission: OrderPermission.READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
