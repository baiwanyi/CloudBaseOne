/**
 * 桌台点单页路由元数据：约定式扫描按目录推导为 /order/tables。
 * 复用约定：进入权限取 OrderPermission.UPDATE，分组与订单模块声明一致。
 * 关键约束：无 order:update 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { OrderPermission } from '../../../../../cloudfunctions/order/order.contracts'

export default {
    title: '桌台与点单',
    group: 'order',
    permission: OrderPermission.UPDATE,
    menuOrder: 40,
    isMenu: true,
} satisfies PageMeta
