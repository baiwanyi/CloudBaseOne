/**
 * 语言偏好上下文、Provider 与切换器：集中持有语言偏好，切换后持久化并即时更新字典。
 * 复用约定：默认语言优先取 options 的 default_lang，LANG_KEY 与 DEFAULT_LANG 仅作兜底；本地偏好优先于站点默认语言。
 * 关键约束：切换语言不刷新页面以保留内存中的 CloudBase 登录态；SSR 阶段不访问 localStorage 与 window。
 */
'use client'

import { IconCheck, IconLanguage } from '@tabler/icons-react'
import {
    createContext,
    useCallback,
    useContext,
    useEffect,
    useRef,
    useState,
    type ReactElement,
    type ReactNode,
} from 'react'
import { useSiteMeta } from '@apps/hooks/useSiteMeta'
import { DEFAULT_LANG, LANG_KEY } from '@apps/utils/constants'
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@components/ui/dropdown-menu'
import { Button } from '@packages/components/Button'

export type Lang = 'zh-CN' | 'en'

export interface LanguageContextValue {
    lang: Lang
    setLang: (next: Lang) => void
}

export const LanguageContext = createContext<LanguageContextValue | undefined>(undefined)

/** 读取已持久化的语言偏好；非法或缺失返回 null */
function readStoredLang(): Lang | null {
    if (typeof window === 'undefined') return null
    const stored = localStorage.getItem(LANG_KEY)
    return stored === 'zh-CN' || stored === 'en' ? stored : null
}

const fallbackSetLang = (next: Lang): void => {
    if (typeof window === 'undefined') return
    localStorage.setItem(LANG_KEY, next)
}

const getFallbackLang = (): Lang => readStoredLang() ?? DEFAULT_LANG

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
    const { appInfo } = useSiteMeta()
    const [lang, setLangState] = useState<Lang>(getFallbackLang)
    const hasStoredLang = useRef(readStoredLang() !== null)

    useEffect(() => {
        if (!hasStoredLang.current) setLangState(appInfo.defaultLang)
    }, [appInfo.defaultLang])

    const setLang = useCallback((next: Lang): void => {
        localStorage.setItem(LANG_KEY, next)
        hasStoredLang.current = true
        setLangState(next)
    }, [])

    return (
        <LanguageContext.Provider value={{ lang, setLang }}>
            {children}
        </LanguageContext.Provider>
    )
}

/** 语言切换按钮：下拉选择后立即切换字典，不刷新页面 */
export function LanguageSwitcher(): ReactElement {
    const { lang, setLang } = useLanguage()
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        variant="ghost"
                        size="icon"
                        className="text-muted-foreground hover:text-sidebar-foreground hover:bg-muted-foreground/15"
                        tooltip="切换语言" />
                }>
                <IconLanguage className="size-5" />
                <span className="sr-only">切换语言</span>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="min-w-32">
                {LANG_OPTIONS.map((option) => (
                    <DropdownMenuItem
                        key={option.value}
                        onClick={() => setLang(option.value)}>
                        <IconCheck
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
