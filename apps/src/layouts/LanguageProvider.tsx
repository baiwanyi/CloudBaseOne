/**
 * 语言 Provider 与切换器：集中持有语言偏好，切换后写入本地存储并整页刷新。
 * 复用约定：上下文契约定义在 language-context；LANG_KEY 与 useTranslation 保持一致。
 * 关键约束：切换语言会整页刷新以重新加载字典；SSR 阶段不访问 localStorage 与 window。
 */
'use client'

import { Check, Languages } from 'lucide-react'
import { useCallback, useState, type ReactElement, type ReactNode } from 'react'
import { Button } from '@components/ui/button'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@components/ui/dropdown-menu'
import {
    LanguageContext,
    LANG_KEY,
    useLanguage,
    type Lang,
} from './language-context'

const LANG_OPTIONS: Array<{ value: Lang; label: string }> = [
    { value: 'zh-CN', label: '简体中文' },
    { value: 'en', label: 'English' },
]

interface LanguageProviderProps {
    children: ReactNode
}

export function LanguageProvider({
    children,
}: LanguageProviderProps): ReactElement {
    const [lang, setLangState] = useState<Lang>(() => {
        if (typeof window === 'undefined') return 'zh-CN'
        return (localStorage.getItem(LANG_KEY) as Lang | null) ?? 'zh-CN'
    })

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
