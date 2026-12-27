/**
 * 商品管理页路由元数据：声明标题、路径、所属分组与查看权限码。
 * 复用约定：权限码取本模块 product.contracts.ts，路径经 meta.path 覆盖为 /products。
 * 关键约束：isMenu 配合数据库菜单展示；无权限会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { ProductPermission } from '../../../../../cloudfunctions/product/product.contracts'

export default {
    path: '/products',
    title: '商品管理',
    group: 'product',
    permission: ProductPermission.READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
