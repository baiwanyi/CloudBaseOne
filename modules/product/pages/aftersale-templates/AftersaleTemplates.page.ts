/**
 * 售后模板页路由元数据：路径由约定式扫描按目录推导为 /product/aftersale-templates。
 * 复用约定：权限码取本模块 product.contracts.ts，分组与商品域一致。
 * 关键约束：无权限会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { ProductPermission } from '../../product.contracts'

export default {
    title: '售后模板',
    group: 'product',
    permission: ProductPermission.READ,
    menuOrder: 70,
    isMenu: true,
} satisfies PageMeta
