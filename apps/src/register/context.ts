/**
 * 注册运行时的上下文定义，向布局与页面暴露注册内容。
 * 复用约定：值在启动期由 AppRegister 生成，页面统一通过 useAppRegister 读取。
 * 关键约束：默认值为空集合，未包裹 Provider 时布局只渲染空菜单与空小部件。
 */
import { createContext, useContext } from 'react'
import type { DashboardWidget } from '@apps/types/dashboard'
import type { FrontendRegister } from '@apps/types/register'
import type { FileModuleDefinition, OptionDefinition } from '@packages/contracts'

export interface AppRegisterContextValue {
    routes: FrontendRegister['routes']
    menuGroups: FrontendRegister['menuGroups']
    widgets: DashboardWidget[]
    moduleOptions: readonly OptionDefinition[]
    fileModules: readonly FileModuleDefinition[]
}

export const AppRegisterContext = createContext<AppRegisterContextValue>({
    routes: [],
    menuGroups: [],
    widgets: [],
    moduleOptions: [],
    fileModules: [],
})

/** 读取当前注册运行时内容 */
export function useAppRegister(): AppRegisterContextValue {
    return useContext(AppRegisterContext)
}
