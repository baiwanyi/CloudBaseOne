/**
 * 商品编辑页路由元数据：声明独立编辑路由、标题与查看权限码。
 * 复用约定：权限码取本模块 product.contracts.ts，路径经 meta.path 覆盖为 /product/item/:publicId。
 * 关键约束：publicId 为商品不可变 UUID，由页面入口校验后传入编辑视图；无权限会话由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { ProductPermission } from '../../../../../cloudfunctions/product/product.contracts'

export default {
    path: '/product/item/:publicId',
    title: '编辑商品',
    group: 'product',
    permission: ProductPermission.READ,
    hidden: true,
} satisfies PageMeta
