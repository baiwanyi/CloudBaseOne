/**
 * 路由展示包装：为懒加载页面统一注入 head 元信息与加载占位。
 * 复用约定：页面组件经 React.lazy 包装后传入，元信息取自 useSiteMeta 的站点描述与关键词。
 * 关键约束：useSiteMeta 非立即获取，避免路由切换时重复请求站点信息。
 */
'use client'

import {
    Suspense,
    type ComponentType,
    type LazyExoticComponent,
    type ReactElement,
} from 'react'
import { useSiteMeta } from '@apps/hooks'
import { Loading } from '@packages/components/Loading'
import { AppMeta } from './AppMeta'

interface DisplayComponentProps {
    title: string
    component: LazyExoticComponent<ComponentType<unknown>>
}

export function DisplayComponent({
    title,
    component: Component,
}: DisplayComponentProps): ReactElement {
    const { appInfo } = useSiteMeta({ immediate: false })
    return (
        <>
            <AppMeta>
                <AppMeta.Title>{title}</AppMeta.Title>
                <AppMeta.Description>{appInfo.description ?? undefined}</AppMeta.Description>
                <AppMeta.Keywords>{appInfo.keywords ?? undefined}</AppMeta.Keywords>
            </AppMeta>
            <Suspense fallback={<Loading />}>
                <Component />
            </Suspense>
        </>
    )
}
