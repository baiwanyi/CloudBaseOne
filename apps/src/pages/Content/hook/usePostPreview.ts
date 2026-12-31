/**
 * 列表预览 Hook：读取内容详情并按激活站点模板（无模板时内置模板）渲染预览 HTML。
 * 复用约定：详情走 contentAdminService.get，预览走 staticSitesService.previewContent；
 * 预览结果保存在本地 state，失败经公共 toast 提示，关闭弹窗只清空结果。
 * 关键约束：不触发持久化写入；以 previewingId 标识请求中的行——只有该行按钮显示加载态，
 * 其余行禁用防重入，但不会同时转圈。
 */
'use client'

import { useMutation } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { contentAdminService, staticSitesService } from '@apps/services'
import { toastFailure } from '@packages/components/Toast'
import type { AdminPostItem, ContentPreviewResult, PostType } from '@packages/contracts'

export interface UsePostPreviewResult {
    readonly preview: ContentPreviewResult | null
    /** 请求中的内容 id：null 表示空闲；其余行禁用防重入，只有匹配行显示加载态 */
    readonly previewingId: number | null
    readonly openPreview: (item: AdminPostItem) => void
    readonly closePreview: () => void
}

export const usePostPreview = (postType: PostType): UsePostPreviewResult => {
    const [preview, setPreview] = useState<ContentPreviewResult | null>(null)
    const [previewingId, setPreviewingId] = useState<number | null>(null)
    const mutation = useMutation({
        mutationFn: async (item: AdminPostItem): Promise<ContentPreviewResult> => {
            const { item: detail } = await contentAdminService.get(item.publicId)
            return staticSitesService.previewContent({
                postType,
                title: detail.title,
                slug: detail.slug,
                excerpt: detail.excerpt,
                content: detail.content,
            })
        },
        onSuccess: (result): void => {
            setPreview(result)
            setPreviewingId(null)
        },
        onError: (cause: unknown): void => {
            setPreviewingId(null)
            toastFailure(cause instanceof Error && cause.message.length > 0 ? cause.message : '生成预览失败')
        },
    })
    const closePreview = useCallback((): void => {
        setPreview(null)
    }, [])
    const openPreview = useCallback(
        (item: AdminPostItem): void => {
            setPreviewingId(item.id)
            mutation.mutate(item)
        },
        [mutation],
    )

    return {
        preview,
        previewingId,
        openPreview,
        closePreview,
    }
}
