/**
 * 配方管理页路由元数据：路径由约定式扫描按目录推导为 /inventory/recipes。
 * 复用约定：权限码取 inventory.contracts.ts，分组与库存域一致。
 * 关键约束：无 stock:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { InventoryPermission } from '../../../../../cloudfunctions/inventory/inventory.contracts'

export default {
    title: '配方管理',
    group: 'inventory',
    permission: InventoryPermission.READ,
    menuOrder: 40,
    isMenu: true,
} satisfies PageMeta
