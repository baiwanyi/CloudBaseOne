/**
 * 库存流水页路由元数据：路径由约定式扫描按目录推导为 /inventory/logs。
 * 复用约定：权限码取 inventory.contracts.ts，分组与库存域一致。
 * 关键约束：无 stock:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { InventoryPermission } from '../../../../../cloudfunctions/inventory/inventory.contracts'

export default {
    title: '库存流水',
    group: 'inventory',
    permission: InventoryPermission.READ,
    menuOrder: 20,
    isMenu: true,
} satisfies PageMeta
