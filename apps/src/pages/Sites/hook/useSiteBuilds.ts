/**
 * 站点生成与发布 Hook：生成历史、签名预览、差异发布与历史回滚。
 * 复用约定：预览结果由签名快照产生，确认发布时复用预览 buildId，不重复生成。
 * 关键约束：签名预览有效期 900 秒，过期后可重新生成预览；失败补偿状态由后端返回。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { staticSitesService } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { SiteBuildItem, SitePreviewResult } from '@packages/contracts'

export interface UseSiteBuildsResult {
    builds: SiteBuildItem[]
    isLoading: boolean
    isPending: boolean
    error: string | null
    preview: SitePreviewResult | null
    clearPreview: () => void
    generatePreview: () => void
    publish: (buildId?: number) => void
    rollback: (buildId: number) => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useSiteBuilds = (): UseSiteBuildsResult => {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const [error, setError] = useState<string | null>(null)
    const [preview, setPreview] = useState<SitePreviewResult | null>(null)
    const query = useQuery({
        queryKey: ['static-sites', 'builds', 'list'],
        queryFn: () => staticSitesService.listBuilds(),
    })
    const invalidate = (): Promise<void> =>
        queryClient.invalidateQueries({ queryKey: ['static-sites'] }).then(() => undefined)

    const previewMutation = useMutation({
        mutationFn: () => staticSitesService.previewBuild(),
        onSuccess: (result) => {
            setError(null)
            setPreview(result.preview)
            toastSuccess(t('sites.toast.previewGenerated'))
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, t('sites.toast.previewFailed'))
            setError(message)
            toastFailure(message)
        },
    })
    const publishMutation = useMutation({
        mutationFn: (buildId?: number) => staticSitesService.publishBuild(buildId),
        onSuccess: async () => {
            setError(null)
            setPreview(null)
            await invalidate()
            toastSuccess(t('sites.toast.published'))
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, t('sites.toast.publishFailed'))
            setError(message)
            toastFailure(message)
        },
    })
    const rollbackMutation = useMutation({
        mutationFn: (buildId: number) => staticSitesService.rollbackBuild(buildId),
        onSuccess: async () => {
            setError(null)
            await invalidate()
            toastSuccess(t('sites.toast.rolledBack'))
        },
        onError: (cause: unknown) => {
            const message = getErrorText(cause, t('sites.toast.rollbackFailed'))
            setError(message)
            toastFailure(message)
        },
    })

    return {
        builds: query.data ?? [],
        isLoading: query.isLoading,
        isPending: previewMutation.isPending || publishMutation.isPending || rollbackMutation.isPending,
        error,
        preview,
        clearPreview: () => setPreview(null),
        generatePreview: () => previewMutation.mutate(),
        publish: (buildId) => publishMutation.mutate(buildId),
        rollback: (buildId) => rollbackMutation.mutate(buildId),
    }
}
