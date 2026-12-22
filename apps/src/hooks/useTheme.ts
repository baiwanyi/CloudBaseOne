/**
 * 主题读取 Hook：基于 next-themes 提供稳定的主题值与切换入口。
 * 复用约定：底层主题持久化、系统偏好与 class 同步由 next-themes 承担，本 Hook 只做契约适配。
 * 关键约束：以 resolvedTheme 作为实际主题，避免 system 模式返回非 light/dark 值。
 */
'use client'

import { useTheme as useNextTheme } from 'next-themes'
import { useCallback } from 'react'

export interface AppTheme {
    theme: 'light' | 'dark'
    toggleTheme: () => void
}

export const useTheme = (): AppTheme => {
    const { resolvedTheme, setTheme } = useNextTheme()
    const theme = resolvedTheme === 'dark' ? 'dark' : 'light'
    const toggleTheme = useCallback((): void => {
        setTheme(theme === 'dark' ? 'light' : 'dark')
    }, [setTheme, theme])
    return { theme, toggleTheme }
}
