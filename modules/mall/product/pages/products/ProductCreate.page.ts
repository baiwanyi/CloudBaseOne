/**
 * 商品新建页路由元数据：声明独立新建路由、标题与查看权限码。
 * 复用约定：权限码取本模块 product.contracts.ts，路径经 meta.path 覆盖为 /product/item/create。
 * 关键约束：hidden 避免重复出现在侧栏；无权限会话由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { ProductPermission } from '../../../../../cloudfunctions/product/product.contracts'

export default {
    path: '/product/item/create',
    title: '新建商品',
    group: 'product',
    permission: ProductPermission.READ,
    hidden: true,
} satisfies PageMeta
