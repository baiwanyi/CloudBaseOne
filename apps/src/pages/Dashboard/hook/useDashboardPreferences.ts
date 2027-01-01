/**
 * 仪表盘偏好数据 Hook：读取与保存当前登录用户的 tenant_usermeta 仪表盘配置。
 * 复用约定：queryKey 为 ['dashboard', 'preferences', 'detail']，保存成功后按资源前缀失效并回调关闭弹窗。
 * 关键约束：tenant_id 与 uid 由后端按登录身份推导，前端不传；读取失败暴露可观测错误，写失败向用户提示。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from '@apps/hooks'
import { dashboardService } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import type { DashboardPreferences } from '@packages/contracts'

export interface UseDashboardPreferencesParams {
    readonly onSaved?: () => void
}

export interface UseDashboardPreferencesResult {
    preferences: DashboardPreferences
    isLoading: boolean
    isSaving: boolean
    error: string | null
    savePreferences: (preferences: DashboardPreferences) => void
}

const EMPTY_PREFERENCES: DashboardPreferences = { order: [], hidden: [] }
const PREFERENCES_KEY = ['dashboard', 'preferences', 'detail'] as const

export const useDashboardPreferences = (params: UseDashboardPreferencesParams = {}): UseDashboardPreferencesResult => {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const query = useQuery({
        queryKey: PREFERENCES_KEY,
        queryFn: ({ signal }) => dashboardService.getPreferences(signal),
        staleTime: 60_000,
        retry: 0,
    })

    const saveMutation = useMutation({
        mutationFn: (preferences: DashboardPreferences) => dashboardService.savePreferences(preferences),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['dashboard', 'preferences', 'detail'] })
            params.onSaved?.()
            toastSuccess(t('dashboard.toast.saved'))
        },
        onError: (error: unknown) =>
            toastFailure(error instanceof Error && error.message.length > 0 ? error.message : t('common.failed')),
    })

    return {
        preferences: query.data ?? EMPTY_PREFERENCES,
        isLoading: query.isLoading,
        isSaving: saveMutation.isPending,
        error: query.isError
            ? query.error instanceof Error && query.error.message.length > 0
                ? query.error.message
                : t('common.failed')
            : null,
        savePreferences: saveMutation.mutate,
    }
}
