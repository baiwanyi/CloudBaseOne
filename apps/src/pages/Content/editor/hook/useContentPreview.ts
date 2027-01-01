/**
 * 内容预览 Hook：提交编辑器当前标题与 Markdown 正文，由后端按当前激活站点模板渲染 HTML。
 * 复用约定：经 TanStack Query 的 useMutation 调用 staticSitesService.previewContent；
 * 预览结果保存在本地 state，失败经公共 toast 提示，关闭弹窗只清空结果。
 * 关键约束：不触发任何持久化写入；请求进行中由调用方禁用预览按钮防重入。
 */
'use client'

import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { staticSitesService } from '@apps/services'
import { toastFailure } from '@packages/components/Toast'
import type { ContentPreviewInput, ContentPreviewResult } from '@packages/contracts'

export interface UseContentPreviewResult {
    readonly preview: ContentPreviewResult | null
    readonly isPreviewing: boolean
    readonly openPreview: (input: ContentPreviewInput) => void
    readonly closePreview: () => void
}

export const useContentPreview = (): UseContentPreviewResult => {
    const { t } = useTranslation()
    const [preview, setPreview] = useState<ContentPreviewResult | null>(null)
    const mutation = useMutation({
        mutationFn: (input: ContentPreviewInput): Promise<ContentPreviewResult> =>
            staticSitesService.previewContent(input),
        onSuccess: (result): void => {
            setPreview(result)
        },
        onError: (cause: unknown): void => {
            toastFailure(
                cause instanceof Error && cause.message.length > 0 ? cause.message : t('content.toast.previewFailed'),
            )
        },
    })

    return {
        preview,
        isPreviewing: mutation.isPending,
        openPreview: mutation.mutate,
        closePreview: (): void => {
            setPreview(null)
        },
    }
}
