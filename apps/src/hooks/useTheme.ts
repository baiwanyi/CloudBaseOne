/**
 * 主题读取 Hook：基于项目内主题 Context 提供稳定的主题值与切换入口。
 * 复用约定：持久化、系统偏好与 class 同步由 ThemeProvider 承担，本 Hook 只做契约适配。
 * 关键约束：对外只暴露 light/dark 二元主题，避免 system 偏好泄漏到业务层。
 */
'use client'

import { useCallback } from 'react'
import { useThemeContext } from '@apps/layouts/theme-context'

export interface AppTheme {
    theme: 'light' | 'dark'
    toggleTheme: () => void
}

export const useTheme = (): AppTheme => {
    const { theme, setTheme } = useThemeContext()
    const toggleTheme = useCallback((): void => {
        setTheme(theme === 'dark' ? 'light' : 'dark')
    }, [setTheme, theme])
    return { theme, toggleTheme }
}
