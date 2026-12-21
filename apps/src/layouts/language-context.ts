/**
 * 语言偏好上下文契约：集中定义存储键、类型与读取 Hook。
 * 复用约定：Provider 与切换器共用本模块；LANG_KEY 须与 useTranslation 保持一致。
 * 关键约束：SSR 阶段不访问 localStorage 与 window；未包裹 Provider 时回退本地存储直读。
 */
'use client'

import { createContext, useContext } from 'react'

export const LANG_KEY = 'cloudbaseone_lang'
export const DEFAULT_LANG = 'zh-CN'

export type Lang = 'zh-CN' | 'en'

export interface LanguageContextValue {
    lang: Lang
    setLang: (next: Lang) => void
}

export const LanguageContext = createContext<LanguageContextValue | undefined>(
    undefined,
)

const fallbackSetLang = (next: Lang): void => {
    if (typeof window === 'undefined') return
    localStorage.setItem(LANG_KEY, next)
    window.location.reload()
}

const getFallbackLang = (): Lang => {
    if (typeof window === 'undefined') return DEFAULT_LANG
    return (localStorage.getItem(LANG_KEY) as Lang | null) ?? DEFAULT_LANG
}

/** 读取语言偏好；未包裹 Provider 时回退 localStorage 直读 */
export function useLanguage(): LanguageContextValue {
    const context = useContext(LanguageContext)
    if (context) return context
    return { lang: getFallbackLang(), setLang: fallbackSetLang }
}
