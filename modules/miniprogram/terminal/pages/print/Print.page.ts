/**
 * 打印管理页路由元数据：约定式扫描按目录推导为 /terminal/print。
 * 复用约定：进入权限取 ProductPermission.UPDATE，分组与终端模块声明一致。
 * 关键约束：无 product:update 权限的会话访问由权限守卫拦截。
 */
import type { PageMeta } from '@packages/register/types'
import { ProductPermission } from '../../../../../cloudfunctions/product/product.contracts'

export default {
    title: '打印设备与模板',
    group: 'terminal',
    permission: ProductPermission.UPDATE,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
