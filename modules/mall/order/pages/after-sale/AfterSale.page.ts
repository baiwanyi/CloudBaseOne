/**
 * 售后审核队列页路由元数据：约定式扫描按目录推导为 /order/after-sale。
 * 复用约定：页面进入权限取 OrderPermission.READ，审核写操作由后端 order:update 守卫校验；分组与订单模块一致。
 * 关键约束：无 order:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { OrderPermission } from '../../../../../cloudfunctions/order/order.contracts'

export default {
    title: '售后审核',
    group: 'order',
    permission: OrderPermission.READ,
    menuOrder: 20,
    isMenu: true,
} satisfies PageMeta
