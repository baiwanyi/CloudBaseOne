/**
 * 主题上下文契约：定义偏好类型、存储键与 Context，供 Provider 和 Hook 共用。
 * 复用约定：主题类型复用 @apps/types/themes；resolveTheme 为纯函数，便于单测覆盖 system 解析。
 * 关键约束：storageKey 保持 cloudbaseoneThemes 以延续既有用户设置；对外只暴露 light/dark 二元主题。
 */
'use client'

import { createContext, useContext } from 'react'
import type { Theme } from '@apps/types/themes'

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
