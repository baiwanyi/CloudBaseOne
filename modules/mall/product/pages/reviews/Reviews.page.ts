/**
 * 商品评价页路由元数据：约定式扫描按目录推导为 /product/reviews。
 * 复用约定：进入权限取 ProductPermission.READ，审核与回复由后端 product:update 守卫校验；分组与商品模块一致。
 * 关键约束：无 product:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { ProductPermission } from '../../../../../cloudfunctions/product/product.contracts'

export default {
    title: '评价审核',
    group: 'product',
    permission: ProductPermission.READ,
    menuOrder: 90,
    isMenu: true,
} satisfies PageMeta
