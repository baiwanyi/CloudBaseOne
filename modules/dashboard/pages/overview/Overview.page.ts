/**
 * 经营概览页路由元数据：约定式扫描按目录推导为 /dashboard/overview。
 * 复用约定：进入权限取 DASHBOARD_READ，分组与看板模块声明一致。
 * 关键约束：无 dashboard:read 权限的会话访问由权限守卫拦截。
 */
import { PermissionCode } from '@packages/contracts'
import type { PageMeta } from '@packages/register/types'

export default {
    title: '经营概览与预估',
    group: 'dashboard',
    permission: PermissionCode.DASHBOARD_READ,
    menuOrder: 10,
    isMenu: true,
} satisfies PageMeta
