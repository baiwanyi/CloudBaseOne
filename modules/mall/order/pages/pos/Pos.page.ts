/**
 * 收银台页路由元数据：约定式扫描按目录推导为 /order/pos。
 * 复用约定：进入权限取 OrderPermission.UPDATE，分组与订单模块声明一致。
 * 关键约束：无 order:update 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { OrderPermission } from '../../../../../cloudfunctions/order/order.contracts'

export default {
    title: '收银台',
    group: 'order',
    permission: OrderPermission.UPDATE,
    menuOrder: 30,
    isMenu: true,
} satisfies PageMeta
