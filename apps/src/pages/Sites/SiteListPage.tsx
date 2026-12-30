/**
 * 静态站点列表页：独立承载站点列表、创建与删除入口。
 * 复用约定：数据与操作由 useSites 提供，表格与弹窗复用 Sites/ 下既有布局组件。
 * 关键约束：页面入口不写请求与业务类型；错误信息由 SiteListPanel 经 AppMessage 展示。
 */
'use client'

import { AppAction, AppContent, AppDescription, AppHeader, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { Button } from '@packages/components/Button'
import { useSites } from './hook/useSites'
import { SiteListPanel } from './SiteListPanel'
import type { ReactElement } from 'react'

export default function SiteListPage(): ReactElement {
    const sites = useSites()

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>静态站点</AppTitle>
                <AppAction>
                    <Button onClick={sites.openCreate}>新建站点</Button>
                </AppAction>
                <AppDescription>通过模板渲染生成 HTML 站点，经云存储桶与独立域名发布</AppDescription>
            </AppHeader>
            <AppContent>
                <SiteListPanel {...sites} />
            </AppContent>
        </AppPage>
    )
}
