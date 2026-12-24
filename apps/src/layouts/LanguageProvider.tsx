/**
 * 语言偏好上下文、Provider 与切换器：集中持有语言偏好，切换后持久化并整页刷新。
 * 复用约定：上下文契约与 Provider 同模块维护，LANG_KEY 与 DEFAULT_LANG 复用 @apps/utils/constants，与 useTranslation 共用。
 * 关键约束：切换语言会整页刷新以重新加载字典；SSR 阶段不访问 localStorage 与 window。
 */
'use client'

import { Check, Languages } from 'lucide-react'
import { createContext, useCallback, useContext, useState, type ReactElement, type ReactNode } from 'react'
import { DEFAULT_LANG, LANG_KEY } from '@apps/utils/constants'
import { Button } from '@components/ui/button'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@components/ui/dropdown-menu'

export type Lang = 'zh-CN' | 'en'

export interface LanguageContextValue {
    lang: Lang
    setLang: (next: Lang) => void
}

export const LanguageContext = createContext<LanguageContextValue | undefined>(undefined)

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

const LANG_OPTIONS: Array<{ value: Lang; label: string }> = [
    { value: 'zh-CN', label: '简体中文' },
    { value: 'en', label: 'English' },
]

interface LanguageProviderProps {
    children: ReactNode
}

export function LanguageProvider({ children }: LanguageProviderProps): ReactElement {
    const [lang, setLangState] = useState<Lang>(getFallbackLang)

    const setLang = useCallback((next: Lang): void => {
        localStorage.setItem(LANG_KEY, next)
        setLangState(next)
        if (typeof window !== 'undefined') window.location.reload()
    }, [])

    return (
        <LanguageContext.Provider value={{ lang, setLang }}>
            {children}
        </LanguageContext.Provider>
    )
}

/** 语言切换按钮：下拉选择后整页刷新以重新加载字典 */
export function LanguageSwitcher(): ReactElement {
    const { lang, setLang } = useLanguage()
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-sidebar-accent-foreground hover:bg-sidebar-accent"
                        title="切换语言" />
                }>
                <Languages className="size-5" />
                <span className="sr-only">切换语言</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-32">
                {LANG_OPTIONS.map((option) => (
                    <DropdownMenuItem
                        key={option.value}
                        onClick={() => setLang(option.value)}>
                        <Check
                            className={
                                lang === option.value ? 'size-4' : 'size-4 opacity-0'
                            }
                        />
                        <span>{option.label}</span>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    )
}
