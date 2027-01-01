/**
 * 国际化 Hook：内置默认语言字典兜底 + 本地缓存 + 非默认语言动态分包加载。
 * 复用约定：语言偏好统一取自 LanguageProvider；zh-CN 字典随主包发布（任何网络条件下首屏即用，等价 i18next 的 fallbackLng），
 * en 字典经动态 import 按需加载并获 Vite hash 强缓存；字典中的 "@key" 为同文案别名引用，加载时展开为规范键原文；
 * 字典先落 localStorage（7 天过期，等价 i18next-localstorage-backend）再更新渲染。
 * 关键约束：t() 的查找顺序为当前语言字典 → 内置默认语言字典 → key 原文，弱网下最多短暂显示默认语言而不闪 key；
 * 字典经 useSyncExternalStore 以外部存储形态订阅，快照引用稳定，无 setState 竞态；语言仅支持 zh-CN 与 en。
 */
'use client'

import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { useLanguage, type Lang } from '@apps/layouts/LanguageProvider'
import zhCN from '../locales/zh-CN.json'

type TranslationDict = Record<string, string>

const DICT_CACHE_PREFIX = 'i18n-dict:'
const DICT_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000

/** 展开 "@key" 别名引用：同一文案仅在规范键维护原文，其余键指向该规范键 */
function resolveDict(dict: TranslationDict): TranslationDict {
    return Object.fromEntries(
        Object.entries(dict).map(([key, value]) => [key, value.startsWith('@') ? dict[value.slice(1)] : value]),
    )
}

/** 内置默认语言字典：随主包发布，任何网络条件下首屏即用 */
const FALLBACK_DICT: TranslationDict = resolveDict(zhCN)

/** 非默认语言的字典加载器：动态 import 产出带 hash 的独立 chunk，享受强缓存 */
const DICT_LOADERS: Partial<Record<Lang, () => Promise<{ default: TranslationDict }>>> = {
    en: () => import('../locales/en.json'),
}

/** 字典存储：语言 → 字典；快照引用稳定，切换语言与异步加载完成后经 notify 触发重渲染 */
const dictStore = new Map<Lang, TranslationDict>([['zh-CN', FALLBACK_DICT]])
const dictListeners = new Set<() => void>()
const DICT_CACHE_LANGS: readonly Lang[] = ['en']

function subscribeDict(listener: () => void): () => void {
    dictListeners.add(listener)
    return () => {
        dictListeners.delete(listener)
    }
}

/** 快照读取：目标语言未就绪时回落默认语言字典，保证不闪 key */
function getDictSnapshot(lang: Lang): TranslationDict {
    return dictStore.get(lang) ?? FALLBACK_DICT
}

/** 读取某语言的本地缓存字典；超过 7 天或损坏时返回 null，避免旧翻译长期滞留 */
function readCachedDict(lang: Lang): TranslationDict | null {
    try {
        const raw = localStorage.getItem(DICT_CACHE_PREFIX + lang)
        if (raw === null) return null
        const parsed = JSON.parse(raw) as { time: number; dict: TranslationDict }
        if (Date.now() - parsed.time > DICT_CACHE_TTL_MS) return null
        return resolveDict(parsed.dict)
    } catch {
        return null
    }
}

function writeCachedDict(lang: Lang, dict: TranslationDict): void {
    try {
        localStorage.setItem(DICT_CACHE_PREFIX + lang, JSON.stringify({ time: Date.now(), dict }))
    } catch {
        // 存储超限或被禁用时静默跳过，字典仍可经动态 import 获取
    }
}

// 模块加载时把本地缓存字典同步注入存储：弱网与二次访问首屏即显对应语言
DICT_CACHE_LANGS.forEach((lang) => {
    const cached = readCachedDict(lang)
    if (cached !== null) dictStore.set(lang, cached)
})

/** 异步加载非默认语言字典：动态 import（hash 强缓存）→ 写入存储与本地缓存并广播 */
async function loadDict(lang: Lang): Promise<void> {
    const loader = DICT_LOADERS[lang]
    if (loader === undefined || dictStore.has(lang)) return
    const module = await loader()
    const dict = resolveDict(module.default)
    dictStore.set(lang, dict)
    writeCachedDict(lang, dict)
    dictListeners.forEach((listener) => listener())
}

export function useTranslation() {
    const { lang, setLang } = useLanguage()
    const dict = useSyncExternalStore(subscribeDict, () => getDictSnapshot(lang))

    useEffect(() => {
        // 异步加载属于外部存储更新：完成后写入字典存储并广播，快照变化自动触发重渲染
        if (!dictStore.has(lang)) {
            loadDict(lang).catch((err: unknown) => {
                console.error('[i18n] 字典加载失败', err)
            })
        }
    }, [lang])

    const t = useCallback(
        (key: string, params?: Record<string, string | number>): string => {
            let text = dict[key] ?? FALLBACK_DICT[key] ?? key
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
