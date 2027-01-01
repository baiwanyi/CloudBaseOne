/**
 * 仪表盘内置小部件定义：声明懒加载入口、四列网格尺寸与所需权限。
 * 复用约定：组件遵循 DashboardWidget 契约，由仪表盘首页按 id 去重、按权限过滤后统一懒加载渲染；
 * title 存 i18n key，由消费方（宿主、设置弹窗）经 useTranslation 翻译后展示。
 * 关键约束：id 必须全局唯一，width 限定 1–4 列，permission 必须与后端路由守卫口径一致。
 */
'use client'

import type { DashboardWidget } from '@apps/types/dashboard'
import { PermissionCode } from '@packages/contracts'

/** 套餐用量小部件 */
export const packageUsage: DashboardWidget = {
    id: 'PackageUsage',
    title: 'dashboard.widget.package',
    component: () => import('./layout/PackageUsage').then((mod) => ({ default: mod.PackageUsage })),
    width: 1,
    height: 1,
    refreshInterval: 900,
    permission: PermissionCode.SYSTEM_LOG,
    category: 'stats',
}

/** 媒体资源概览小部件 */
export const mediaOverview: DashboardWidget = {
    id: 'MediaOverview',
    title: 'dashboard.widget.media',
    component: () => import('./layout/MediaOverview').then((mod) => ({ default: mod.MediaOverview })),
    width: 1,
    height: 1,
    refreshInterval: 300,
    permission: PermissionCode.FILE_MANAGE,
    category: 'stats',
}

/** 内容概览小部件 */
export const contentOverview: DashboardWidget = {
    id: 'ContentOverview',
    title: 'dashboard.widget.content',
    component: () => import('./layout/ContentOverview').then((mod) => ({ default: mod.ContentOverview })),
    width: 2,
    height: 1,
    refreshInterval: 300,
    permission: PermissionCode.CONTENT_READ,
    category: 'stats',
}

/** 安全与日志概览小部件 */
export const securityOverview: DashboardWidget = {
    id: 'SecurityOverview',
    title: 'dashboard.widget.security',
    component: () => import('./layout/SecurityOverview').then((mod) => ({ default: mod.SecurityOverview })),
    width: 2,
    height: 2,
    refreshInterval: 300,
    permission: PermissionCode.SYSTEM_LOG,
    category: 'stats',
}

export const builtinWidgets: readonly DashboardWidget[] = [
    packageUsage,
    mediaOverview,
    contentOverview,
    securityOverview,
]
