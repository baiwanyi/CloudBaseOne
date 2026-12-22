/**
 * 主题 Provider 与切换按钮：在根节点维护明暗 class、持久化偏好并跟随系统主题。
 * 复用约定：主题状态经 Context 暴露，业务通过 useTheme 读取稳定契约；CSS 层只依赖 .dark 选择器。
 * 关键约束：storageKey 保持 cloudbaseoneThemes 以延续既有用户设置；切换时抑制过渡避免闪动。
 */
'use client'

import { Moon, Sun } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { useTheme } from '@apps/hooks'
import type { Theme } from '@apps/types/themes'
import { Button } from '@components/ui/button'
import {
    resolveTheme,
    ThemeContext,
    THEME_STORAGE_KEY,
    type ThemeContextValue,
    type ThemePreference,
} from './theme-context'

/** 读取系统当前明暗偏好 */
function readSystemTheme(): Theme {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

/** 读取存储偏好，仅接受 light/dark/system，非法值按 system 处理 */
function readPreference(): ThemePreference {
    const stored = localStorage.getItem(THEME_STORAGE_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored
    return 'system'
}

/** 切换主题时临时禁用全局过渡，避免明暗切换过程中的闪动 */
function suppressTransition(): void {
    const style = document.createElement('style')
    style.textContent = '*,*::before,*::after{transition:none!important}'
    document.head.appendChild(style)
    window.getComputedStyle(document.body)
    window.setTimeout(() => style.remove(), 1)
}

/** 把主题同步到根节点 class 与 colorScheme */
function applyTheme(theme: Theme): void {
    const root = document.documentElement
    root.classList.toggle('dark', theme === 'dark')
    root.style.colorScheme = theme
}

interface ThemeProviderProps {
    children: ReactNode
}

export function ThemeProvider({ children }: ThemeProviderProps): ReactElement {
    const [preference, setPreference] = useState<ThemePreference>(readPreference)
    const [systemTheme, setSystemTheme] = useState<Theme>(readSystemTheme)
    const theme = resolveTheme(preference, systemTheme)

    useEffect(() => {
        const media = window.matchMedia('(prefers-color-scheme: dark)')
        const handleChange = (event: MediaQueryListEvent): void => {
            setSystemTheme(event.matches ? 'dark' : 'light')
        }
        media.addEventListener('change', handleChange)
        return () => media.removeEventListener('change', handleChange)
    }, [])

    useEffect(() => {
        const handleStorage = (event: StorageEvent): void => {
            if (event.key !== THEME_STORAGE_KEY) return
            const next = event.newValue
            setPreference(next === 'light' || next === 'dark' || next === 'system' ? next : 'system')
        }
        window.addEventListener('storage', handleStorage)
        return () => window.removeEventListener('storage', handleStorage)
    }, [])

    useEffect(() => {
        applyTheme(theme)
        suppressTransition()
    }, [theme])

    const setTheme = useCallback((next: Theme): void => {
        setPreference(next)
        localStorage.setItem(THEME_STORAGE_KEY, next)
    }, [])

    const value = useMemo<ThemeContextValue>(() => ({ theme, setTheme }), [setTheme, theme])

    return (
        <ThemeContext.Provider value={value}>
            {children}
        </ThemeContext.Provider>
    )
}

interface ThemeToggleProps {
    className?: string
}

export function ThemeToggle({ className }: ThemeToggleProps): ReactElement {
    const { theme, toggleTheme } = useTheme()
    return (
        <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            className={className}
            title={theme === 'dark' ? '切换到亮色模式' : '切换到暗色模式'}>
            {theme === 'dark' ? <Sun className="size-5" /> : <Moon className="size-5" />}
            <span className="sr-only">切换主题</span>
        </Button>
    )
}
