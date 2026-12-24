/**
 * 页面 head 元信息：以 AppMeta.Title / Description / Keywords 子元素槽位声明标题与 meta 标签。
 * 复用约定：AppMeta 经 Context 注入站点名与站点口号，Title 槽位显式同步 document.title，meta 标签由 React 19 提升到 document.head；其余子节点原样透传。
 * 关键约束：无子节点时返回 null，不渲染任何节点；页面标题为空时不改写文档标题，文档标题按「页面名 - 站点名 - 站点口号」拼接，空段省略。
 */
'use client'

import { createContext, use, useEffect } from 'react'
import { useSiteMeta } from '@apps/hooks'
import type { ReactElement, ReactNode } from 'react'

interface AppMetaProps {
    children?: ReactNode
}

interface MetaSlotProps {
    children?: ReactNode
}

interface SiteMetaContextValue {
    siteName: string
    siteSlogan: string
}

const SiteMetaContext = createContext<SiteMetaContextValue | null>(null)

function extractText(node: ReactNode): string {
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(extractText).join('')
    return ''
}

function MetaTitle({ children }: MetaSlotProps): null {
    const context = use(SiteMetaContext)
    const title = extractText(children).trim()
    const siteName = context?.siteName ?? ''
    const siteSlogan = context?.siteSlogan ?? ''
    useEffect(() => {
        if (title.length > 0) {
            document.title = [title, siteName, siteSlogan].filter((part) => part.length > 0).join(' - ')
        }
    }, [title, siteName, siteSlogan])
    return null
}

function MetaDescription({ children }: MetaSlotProps): ReactElement | null {
    const content = extractText(children).trim()
    return content.length > 0 ? <meta name="description" content={content} /> : null
}

function MetaKeywords({ children }: MetaSlotProps): ReactElement | null {
    const content = extractText(children).trim()
    return content.length > 0 ? <meta name="keywords" content={content} /> : null
}

export function AppMeta({ children }: AppMetaProps): ReactElement | null {
    const { appInfo } = useSiteMeta()
    if (children === undefined || children === null || children === false) return null

    return <SiteMetaContext value={{ siteName: appInfo.name, siteSlogan: appInfo.slogan }}>{children}</SiteMetaContext>
}

AppMeta.Title = MetaTitle
AppMeta.Description = MetaDescription
AppMeta.Keywords = MetaKeywords
