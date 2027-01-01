/**
 * 唯一站点查询 Hook：读取站点详情、更新站点设置并同步下架状态。
 * 复用约定：经 TanStack Query 缓存 current 端点结果，写操作按 ['static-sites'] 失效。
 * 关键约束：current 缺失站点时由后端自动初始化；仅站点设置白名单字段提交。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { staticSitesService } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { SiteDetail, SiteSettings } from '@packages/contracts'

export interface UseSiteDetailResult {
    siteId: number
    detail: SiteDetail | null
    isLoading: boolean
    error: string | null
    actionError: string | null
    isPending: boolean
    clearActionError: () => void
    updateSettings: (settings: SiteSettings) => void
    syncUnpublished: () => void
}

const getErrorText = (error: unknown, fallback: string): string =>
    error instanceof Error && error.message.length > 0 ? error.message : fallback

export const useSiteDetail = (): UseSiteDetailResult => {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const query = useQuery({
        queryKey: ['static-sites', 'current', 'detail'],
        queryFn: staticSitesService.getCurrentSite,
    })
    const invalidate = (): Promise<void> =>
        Promise.all([queryClient.invalidateQueries({ queryKey: ['static-sites'] })]).then(() => undefined)

    const updateMutation = useMutation({
        mutationFn: (settings: SiteSettings) => staticSitesService.updateSite({ settings }),
        onSuccess: async () => {
            setActionError(null)
            await invalidate()
            toastSuccess(t('sites.toast.settingsSaved'))
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, t('sites.toast.settingsSaveFailed'))
            setActionError(message)
            toastFailure(message)
        },
    })
    const syncMutation = useMutation({
        mutationFn: () => staticSitesService.syncUnpublished(),
        onSuccess: async (result) => {
            setActionError(null)
            await invalidate()
            toastSuccess(t('sites.toast.unpublishedSynced', { count: result.synced }))
        },
        onError: (error: unknown) => {
            const message = getErrorText(error, t('sites.toast.unpublishSyncFailed'))
            setActionError(message)
            toastFailure(message)
        },
    })

    return {
        siteId: query.data?.id ?? 0,
        detail: query.data ?? null,
        isLoading: query.isLoading,
        error: query.error instanceof Error ? query.error.message : null,
        actionError,
        isPending: updateMutation.isPending || syncMutation.isPending,
        clearActionError: () => setActionError(null),
        updateSettings: (settings) => updateMutation.mutate(settings),
        syncUnpublished: () => syncMutation.mutate(),
    }
}
