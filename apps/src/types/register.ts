import type { DashboardWidget } from './dashboard'
import type { ComponentType, ReactNode } from 'react'

/** 前端路由注册项：一次声明路径、菜单元数据与所需权限 */
export interface FrontendRoute {
    path: string
    title: string
    component: () => Promise<{ default: ComponentType }>
    icon?: ReactNode
    isMenu?: boolean
    hidden?: boolean
    menuOrder?: number
    group?: string
    feature?: string
    permission?: string
}

/** 仪表盘注册配置：小部件列表与布局参数 */
export interface DashboardRegister {
    widgets: DashboardWidget[]
    layout?: { columns: number; gap: number }
}

/** 前端注册集合：路由、菜单分组与仪表盘配置 */
export interface FrontendRegister {
    routes: FrontendRoute[]
    anonymousRoutes?: FrontendRoute[]
    menuGroups?: Array<{
        key: string
        title: string
        icon?: ReactNode
        order?: number
    }>
    dashboard?: DashboardRegister
}

/** 应用注册契约：启动入口据此构建路由与扩展能力 */
export interface AppRegister {
    frontend: FrontendRegister
}
