/**
 * 仪表盘内置小部件定义：声明懒加载入口、四列网格尺寸与所需权限。
 * 复用约定：组件遵循 DashboardWidget 契约，由仪表盘首页按 id 去重、按权限过滤后统一懒加载渲染。
 * 关键约束：id 必须全局唯一，width 限定 1–4 列，permission 必须与后端路由守卫口径一致。
 */
import type { DashboardWidget } from '@apps/types/dashboard'
import { PermissionCode } from '@packages/contracts'

/** 网关监控小部件 */
export const gatewayMonitor: DashboardWidget = {
    id: 'GatewayMonitor',
    title: '网关监控',
    component: () => import('./GatewayMonitor'),
    width: 4,
    height: 2,
    refreshInterval: 60,
    permission: PermissionCode.SYSTEM_LOG,
    category: 'stats',
}

/** 套餐用量小部件 */
export const packageUsage: DashboardWidget = {
    id: 'PackageUsage',
    title: '套餐用量',
    component: () => import('./PackageUsage'),
    width: 2,
    height: 1,
    refreshInterval: 900,
    permission: PermissionCode.SYSTEM_LOG,
    category: 'stats',
}

/** 媒体资源概览小部件 */
export const mediaOverview: DashboardWidget = {
    id: 'MediaOverview',
    title: '媒体资源',
    component: () => import('./MediaOverview'),
    width: 2,
    height: 1,
    refreshInterval: 300,
    permission: PermissionCode.FILE_MANAGE,
    category: 'stats',
}

/** 内容概览小部件 */
export const contentOverview: DashboardWidget = {
    id: 'ContentOverview',
    title: '内容概览',
    component: () => import('./ContentOverview'),
    width: 4,
    height: 1,
    refreshInterval: 300,
    permission: PermissionCode.CONTENT_READ,
    category: 'stats',
}

/** 安全与日志概览小部件 */
export const securityOverview: DashboardWidget = {
    id: 'SecurityOverview',
    title: '安全与日志概览',
    component: () => import('./SecurityOverview'),
    width: 4,
    height: 2,
    refreshInterval: 300,
    permission: PermissionCode.SYSTEM_LOG,
    category: 'stats',
}

export const builtinWidgets: readonly DashboardWidget[] = [
    gatewayMonitor,
    packageUsage,
    mediaOverview,
    contentOverview,
    securityOverview,
]
