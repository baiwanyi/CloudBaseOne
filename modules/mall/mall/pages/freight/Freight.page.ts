/**
 * 运费与地址配置页路由元数据：路径由约定式扫描按目录推导为 /mall/freight。
 * 复用约定：页面进入权限取 ProductPermission.READ，写操作按按钮级权限再判定；分组与商城模块声明一致。
 * 关键约束：无 product:read 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { ProductPermission } from '../../../../../cloudfunctions/product/product.contracts'

export default {
    title: '运费与地址',
    group: 'mall',
    permission: ProductPermission.READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
