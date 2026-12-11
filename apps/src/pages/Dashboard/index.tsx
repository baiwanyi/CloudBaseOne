/**
 * 框架仪表盘壳，展示注册中心汇总的小部件入口。
 * 复用约定：小部件来自 useAppRegister，不在页面内维护独立清单。
 * 关键约束：页面只负责渲染占位与小部件标题，具体能力由注册的组件自行实现。
 */
'use client'

import { useAppRegister } from '@apps/register/context'
import type { ReactElement } from 'react'

export default function Dashboard(): ReactElement {
    const { widgets } = useAppRegister()

    return (
        <main>
            <h1>仪表盘</h1>
            {widgets.length === 0 ? (
                <p>暂无注册的小部件，可在 apps/register.ts 中追加。</p>
            ) : (
                <ul>
                    {widgets.map((widget) => (
                        <li key={widget.id}>{widget.title}</li>
                    ))}
                </ul>
            )}
        </main>
    )
}
