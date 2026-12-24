/**
 * 框架仪表盘首页：展示注册中心汇总的小部件入口。
 * 复用约定：小部件来自 useAppRegister，页面壳由 AppPage 统一提供。
 * 关键约束：页面只负责渲染占位与小部件标题，具体能力由扩展模块注册的组件自行实现。
 */
'use client'

import { AppContent, AppDescription, AppHeader, AppPage, AppTitle } from '@apps/layouts/AppPage'
import { useAppRegister } from '@apps/register/context'
import type { ReactElement } from 'react'

export default function Dashboard(): ReactElement {
    const { widgets } = useAppRegister()

    return (
        <AppPage>
            <AppHeader>
                <AppTitle>仪表盘</AppTitle>
                <AppDescription>运营数据总览</AppDescription>
            </AppHeader>
            <AppContent>
                {widgets.length === 0 ? (
                    <p className="text-muted-foreground">
                        暂无注册的小部件，可在扩展模块的 module.ts 中追加。
                    </p>
                ) : (
                    <ul className="space-y-2">
                        {widgets.map((widget) => (
                            <li key={widget.id}>{widget.title}</li>
                        ))}
                    </ul>
                )}
            </AppContent>
        </AppPage>
    )
}
