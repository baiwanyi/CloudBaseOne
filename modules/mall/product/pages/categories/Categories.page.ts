/**
 * 分类管理页路由元数据：声明标题、所属分组与查看权限码。
 * 复用约定：权限码取本模块 product.contracts.ts，路径由约定式扫描按目录推导为 /product/categories。
 * 关键约束：isMenu 配合数据库菜单展示；无权限会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { ProductPermission } from '../../../../../cloudfunctions/product/product.contracts'

export default {
    title: '分类管理',
    group: 'product',
    permission: ProductPermission.READ,
    menuOrder: 20,
    isMenu: true,
} satisfies PageMeta
