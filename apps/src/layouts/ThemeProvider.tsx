/**
 * 主题上下文、Provider 与切换按钮：在根节点维护明暗 class、持久化偏好并跟随系统主题。
 * 复用约定：主题类型复用 @apps/types/themes，主题状态经 useThemeContext 读取；resolveTheme 为纯函数便于单测覆盖。
 * 关键约束：storageKey 保持 cloudbaseoneThemes 以延续既有用户设置；对外只暴露 light/dark 二元主题，切换时抑制过渡避免闪动。
 */
'use client'

import { IconMoon, IconSun } from '@tabler/icons-react'
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useMemo,
    useState,
    type ReactElement,
    type ReactNode,
} from 'react'
import type { Theme } from '@apps/types/themes'
import { Button } from '@packages/components/Button'

export const THEME_STORAGE_KEY = 'cloudbaseoneThemes'

export type ThemePreference = Theme | 'system'

export interface ThemeContextValue {
    theme: Theme
    setTheme: (theme: Theme) => void
}

const DEFAULT_CONTEXT: ThemeContextValue = {
    theme: 'light',
    setTheme: () => undefined,
}

export const ThemeContext = createContext<ThemeContextValue>(DEFAULT_CONTEXT)

/** 把存储偏好解析为二元主题：仅 light/dark 直接采用，system 及非法值回退系统偏好 */
export function resolveTheme(preference: string | null, systemTheme: Theme): Theme {
    if (preference === 'light' || preference === 'dark') return preference
    return systemTheme
}

/** 读取主题上下文，未包裹 Provider 时返回只读默认值 */
export function useThemeContext(): ThemeContextValue {
    return useContext(ThemeContext)
}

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
    const { theme, setTheme } = useThemeContext()
    const toggleTheme = useCallback((): void => {
        setTheme(theme === 'dark' ? 'light' : 'dark')
    }, [setTheme, theme])
    return (
        <Button
            variant="ghost"
            size="icon"
            onClick={toggleTheme}
            className={className}
            tooltip={theme === 'dark' ? '切换到亮色模式' : '切换到暗色模式'}>
            {theme === 'dark' ? <IconSun className="size-5" /> : <IconMoon className="size-5" />}
            <span className="sr-only">切换主题</span>
        </Button>
    )
}
