/**
 * 页面 head 元信息：以 AppMeta.Title / Description / Keywords 子元素槽位声明标题与 meta 标签。
 * 复用约定：AppMeta 经 Context 注入站点名与加载态，槽位组件生成 React 19 原生 title/meta 并提升到 document.head；其余子节点原样透传。
 * 关键约束：无子节点时返回 null，不渲染任何节点；标题加载中显示占位，站点名取自 appInfo.name。
 */
'use client'

import { createContext, use } from 'react'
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
    isLoading: boolean
}

const SiteMetaContext = createContext<SiteMetaContextValue | null>(null)

function extractText(node: ReactNode): string {
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(extractText).join('')
    return ''
}

function MetaTitle({ children }: MetaSlotProps): ReactElement | null {
    const context = use(SiteMetaContext)
    const title = extractText(children).trim()
    if (title.length === 0) return null
    if (context === null) return <title>{title}</title>
    if (context.isLoading) return <title>加载中...</title>
    return <title>{title} - {context.siteName}</title>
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
    const { appInfo, isLoading } = useSiteMeta()
    if (children === undefined || children === null || children === false) return null

    return (
        <SiteMetaContext value={{ siteName: appInfo.name, isLoading }}>
            {children}
        </SiteMetaContext>
    )
}

AppMeta.Title = MetaTitle
AppMeta.Description = MetaDescription
AppMeta.Keywords = MetaKeywords
