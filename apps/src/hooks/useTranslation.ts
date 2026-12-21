/**
 * 国际化 Hook，按语言偏好懒加载 locales 字典并提供模板替换。
 * 复用约定：语言偏好存 localStorage.cloudbaseone_lang，字典文件位于 /locales/{lang}.json。
 * 关键约束：字典按语言与命名空间缓存；切换语言时清空缓存以重新加载。
 */
'use client'

import { useCallback, useEffect, useState } from 'react'

type TranslationDict = Record<string, string>

const LANG_KEY = 'cloudbaseone_lang'
const DEFAULT_LANG = 'zh-CN'
const dictCache = new Map<string, TranslationDict>()

export function useTranslation(namespace = 'common') {
    const [lang, setLangState] = useState(
        () => localStorage.getItem(LANG_KEY) || DEFAULT_LANG,
    )
    const [dict, setDict] = useState<TranslationDict>({})

    useEffect(() => {
        const cacheKey = `${lang}:${namespace}`
        let isActive = true
        const loadDict = async (): Promise<void> => {
            const cached = dictCache.get(cacheKey)
            if (cached) {
                if (isActive) setDict(cached)
                return
            }
            const res = await fetch(`/locales/${lang}.json`)
            if (!res.ok) throw new Error(`语言字典加载失败: HTTP ${res.status}`)
            if (!res.headers.get('content-type')?.includes('application/json')) {
                throw new Error(`语言字典加载失败: /locales/${lang}.json 返回非 JSON 内容`)
            }
            const data = (await res.json()) as TranslationDict
            dictCache.set(cacheKey, data)
            if (isActive) setDict(data)
        }
        void loadDict().catch((err: unknown) => {
            console.error('[i18n] 字典加载失败', err)
        })
        return () => {
            isActive = false
        }
    }, [lang, namespace])

    const setLang = useCallback((newLang: string) => {
        localStorage.setItem(LANG_KEY, newLang)
        setLangState(newLang)
        dictCache.clear()
    }, [])

    const t = useCallback(
        (key: string, params?: Record<string, string | number>): string => {
            let text = dict[key] || key
            if (params) {
                Object.entries(params).forEach(([name, value]) => {
                    text = text.replace(`{${name}}`, String(value))
                })
            }
            return text
        },
        [dict],
    )

    return { t, lang, setLang }
}
