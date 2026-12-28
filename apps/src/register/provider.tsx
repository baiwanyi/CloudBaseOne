/**
 * 注册运行时 Provider，把注册阶段汇总的内容注入 React 树。
 * 复用约定：值来自 register.ts 的注册契约，布局与页面统一通过 useAppRegister 读取。
 * 关键约束：仅提供注册内容的分发，不负责路由构建或业务数据请求。
 */
'use client'

import type { AppRegister } from '@apps/types/register'
import type { FileModuleDefinition, OptionDefinition } from '@packages/contracts'
import { AppRegisterContext } from './context'
import type { ReactElement, ReactNode } from 'react'

interface BuildAppRegisterProps {
    register: AppRegister
    moduleOptions?: readonly OptionDefinition[]
    fileModules?: readonly FileModuleDefinition[]
    children: ReactNode
}

export function BuildAppRegister({
    register,
    moduleOptions = [],
    fileModules = [],
    children,
}: BuildAppRegisterProps): ReactElement {
    return (
        <AppRegisterContext.Provider
            value={{
                routes: register.frontend.routes,
                menuGroups: register.frontend.menuGroups,
                widgets: register.frontend.dashboard?.widgets ?? [],
                moduleOptions,
                fileModules,
            }}>
            {children}
        </AppRegisterContext.Provider>
    )
}
