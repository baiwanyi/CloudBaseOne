/**
 * 主题上下文契约，定义前端主题状态与切换入口。
 * 复用约定：主题 Provider 实现本接口，useTheme 统一从上下文读取。
 * 关键约束：未包裹 Provider 时上下文为 undefined，由 Hook 显式报错。
 */
'use client'

import { createContext } from 'react'
import type { Context } from 'react'

export type Theme = 'light' | 'dark'

export interface ThemeContextValue {
    theme: Theme
    toggleTheme: () => void
}

export const ThemeContext: Context<ThemeContextValue | undefined> =
    createContext<ThemeContextValue | undefined>(undefined)
