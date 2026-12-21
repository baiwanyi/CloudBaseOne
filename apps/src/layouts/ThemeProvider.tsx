/**
 * 主题 Provider 与切换按钮：持有亮/暗主题状态并同步到 html 根节点与本地存储。
 * 复用约定：Context 使用 @apps/types/themes 的 ThemeContext 定义；组件内通过 useTheme 读取。
 * 关键约束：未配置存储时跟随系统 prefers-color-scheme；脱离 Provider 使用 useTheme 会报错。
 */
'use client'

import { Moon, Sun } from 'lucide-react'
import {
    useCallback,
    useEffect,
    useState,
    type ReactElement,
    type ReactNode,
} from 'react'
import { useTheme } from '@apps/hooks'
import { ThemeContext, type Theme } from '@apps/types/themes'
import { Button } from '@components/ui/button'

const STORAGE_KEY = 'cloudbaseoneThemes'

function getInitialTheme(): Theme {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'dark' || stored === 'light') return stored
    return window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
}

interface ThemeProviderProps {
    children: ReactNode
}

export function ThemeProvider({ children }: ThemeProviderProps): ReactElement {
    const [theme, setTheme] = useState<Theme>(getInitialTheme)

    useEffect(() => {
        const root = document.documentElement
        root.classList.toggle('dark', theme === 'dark')
        localStorage.setItem(STORAGE_KEY, theme)
    }, [theme])

    const toggleTheme = useCallback((): void => {
        setTheme((previous) => (previous === 'dark' ? 'light' : 'dark'))
    }, [])

    return (
        <ThemeContext.Provider value={{ theme, toggleTheme }}>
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
