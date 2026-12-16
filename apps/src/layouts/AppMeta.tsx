/**
 * 页面 head 元信息：标题、描述与关键词。
 * 复用约定：站点名取自 APP_INFO；依赖 React 19 原生 title/meta 提升到 document.head。
 * 关键约束：四项均为空时返回 null，不渲染任何节点；加载中显示占位标题。
 */
'use client'

import { useSiteMeta } from '@apps/hooks'
import type { ReactElement, ReactNode } from 'react'

interface AppMetaProps {
    title?: string
    description?: string
    keywords?: string
    children?: ReactNode
}

export function AppMeta({
    title,
    description,
    keywords,
    children,
}: AppMetaProps): ReactElement | null {
    const { appInfo, isLoading } = useSiteMeta()
    if (!title && !description && !keywords && !children) return null
    return (
        <>
            {title && (
                <title>
                    {isLoading ? '加载中...' : `${title} - ${appInfo.name}`}
                </title>
            )}
            {description && <meta name="description" content={description} />}
            {keywords && <meta name="keywords" content={keywords} />}
            {children}
        </>
    )
}
