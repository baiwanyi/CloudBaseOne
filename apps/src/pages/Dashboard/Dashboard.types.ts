/**
 * 仪表盘页面类型：集中内容与安全概览小部件的聚合结果结构。
 * 复用约定：由子域 Query Hook 与 layout 小部件共同导入，服务层 DTO 直接复用 @packages/contracts 契约。
 * 关键约束：仅包含展示所需计数，不重复定义服务层已有类型，不暴露日志正文或用户凭证。
 */
'use client'

export interface ContentOverviewData {
    total: number
    published: number
    draft: number
    categories: number
}

export interface SecurityOverviewData {
    operations: number
    errors: number
    logins: number
    failedLogins: number
}

/** 仪表盘设置弹窗中的小部件条目 */
export interface DashboardWidgetItem {
    readonly id: string
    readonly title: string
    readonly isVisible: boolean
}
