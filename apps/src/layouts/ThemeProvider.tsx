/**
 * 主题 Provider 与切换按钮：基于 next-themes 提供 class 模式主题与系统偏好跟随。
 * 复用约定：持久化、系统偏好与根节点 class 同步由 next-themes 承担，业务通过 useTheme 读取稳定契约。
 * 关键约束：storageKey 保持 cloudbaseoneThemes 以延续既有用户设置；切换按钮只依赖 useTheme。
 */
'use client'

import { Moon, Sun } from 'lucide-react'
import { ThemeProvider as NextThemeProvider } from 'next-themes'
import { useTheme } from '@apps/hooks'
import { Button } from '@components/ui/button'
import type { ReactElement, ReactNode } from 'react'

const STORAGE_KEY = 'cloudbaseoneThemes'

interface ThemeProviderProps {
    children: ReactNode
}

export function ThemeProvider({ children }: ThemeProviderProps): ReactElement {
    return (
        <NextThemeProvider
            attribute="class"
            storageKey={STORAGE_KEY}
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange>
            {children}
        </NextThemeProvider>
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
