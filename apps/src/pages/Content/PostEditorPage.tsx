/**
 * 内容编辑页入口：独立全屏路由，按 publicId 加载详情后挂载块编辑器工作区。
 * 复用约定：文档字段与保存流程由 usePostEditor 提供，工作区装配在 editor/layout 下，页面随 AppLayout 壳层展示侧边栏与全局顶栏。
 * 关键约束：create 标识进入新建态不查详情；详情加载失败时不挂载编辑器，避免空文档覆盖既有正文；工作区以 publicId 为 key 隔离状态。
 */
'use client'

import { useParams } from 'react-router'
import { useTranslation } from '@apps/hooks'
import { Skeleton } from '@components/ui/skeleton'
import { Alert } from '@packages/components/Alert'
import { Button } from '@packages/components/Button'
import { PostEditorWorkspace } from './editor/layout/PostEditorWorkspace'
import { CREATE_POST_PUBLIC_ID, usePostEditor } from './hook/usePostEditor'
import type { ReactElement } from 'react'

function EditorPageSkeleton(): ReactElement {
    return (
        <div className="absolute inset-0 flex min-h-0 flex-col overflow-hidden bg-background">
            <div className="flex h-13 shrink-0 items-center gap-2 border-b border-border bg-card px-3">
                <Skeleton className="size-7 rounded-lg" />
                <Skeleton className="h-4 w-40" />
                <div className="flex-1" />
                <Skeleton className="h-8 w-16 rounded-lg" />
            </div>
            <div className="flex min-h-0 flex-1">
                <div className="min-w-0 flex-1 overflow-hidden px-4 pt-8 sm:px-8 lg:px-16">
                    <div className="mx-auto flex w-full max-w-190 flex-col gap-4">
                        <Skeleton className="h-8 w-2/3" />
                        <Skeleton className="h-4 w-full" />
                        <Skeleton className="h-4 w-11/12" />
                        <Skeleton className="mt-4 h-56 w-full rounded-xl" />
                    </div>
                </div>
                <div className="hidden w-80 shrink-0 flex-col gap-3 border-l border-border bg-card p-4 lg:flex">
                    <Skeleton className="h-7 w-full rounded-lg" />
                    <Skeleton className="h-4 w-24" />
                    <Skeleton className="h-8 w-full rounded-lg" />
                    <Skeleton className="h-24 w-full rounded-lg" />
                </div>
            </div>
        </div>
    )
}

export default function PostEditorPage(): ReactElement {
    const params = useParams<{ publicId: string }>()
    const publicId = params.publicId ?? CREATE_POST_PUBLIC_ID
    const postEditor = usePostEditor(publicId)
    const { t } = useTranslation()

    if (postEditor.isLoading) return <EditorPageSkeleton />

    if (postEditor.error !== null) {
        return (
            <div className="absolute inset-0 flex items-center justify-center bg-background p-6">
                <div className="flex w-full max-w-md flex-col gap-4">
                    <Alert title={postEditor.error} variant="destructive" />
                    <Button type="button" variant="outline" onClick={postEditor.handleCancel}>
                        {t('common.back')}
                    </Button>
                </div>
            </div>
        )
    }

    return <PostEditorWorkspace key={publicId} postEditor={postEditor} t={t} />
}
