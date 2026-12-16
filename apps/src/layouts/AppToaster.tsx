/**
 * 全局 Toast 容器：挂载 sonner Toaster 并跟随应用当前明暗主题。
 * 复用约定：业务侧统一调用 sonner 的 toast API，由启动入口在 Provider 栈内挂载一次。
 * 关键约束：必须位于 ThemeProvider 内部才能读取主题；未挂载时所有 toast 调用不会渲染。
 */
'use client'

import { type ReactElement } from 'react'
import { Toaster } from 'sonner'
import { useTheme } from '@apps/hooks'

/** 全局 Toast 渲染出口，固定在视口上方居中 */
export function AppToaster(): ReactElement {
    const { theme } = useTheme()
    return <Toaster theme={theme} position="top-center" richColors closeButton />
}
