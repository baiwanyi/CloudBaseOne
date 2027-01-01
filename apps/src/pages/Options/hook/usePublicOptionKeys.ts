/**
 * 公开配置白名单管理 Hook：读取已公开配置键并封装授权与撤销。
 * 复用约定：数据经 optionsAdminService 管理端点，TanStack Query 以 options 前缀缓存，写操作成功后失效配置缓存。
 * 关键约束：仅非加密且启用的配置项可授权公开；撤销即时生效；管理端点要求 config:manage 会话。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { optionsAdminService } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'

export interface UsePublicOptionKeysResult {
    keys: string[]
    isLoading: boolean
    error: string | null
    actionError: string | null
    isSubmitting: boolean
    clearActionError: () => void
    grant: (key: string) => void
    revoke: (key: string) => void
}

const PUBLIC_KEYS_QUERY_KEY = ['options', 'admin', 'public-keys'] as const

export function usePublicOptionKeys(): UsePublicOptionKeysResult {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const [actionError, setActionError] = useState<string | null>(null)
    const query = useQuery({
        queryKey: PUBLIC_KEYS_QUERY_KEY,
        queryFn: ({ signal }) => optionsAdminService.listPublicKeys({ signal }),
        staleTime: 30_000,
    })

    const handleError = (error: unknown): void => {
        const message = error instanceof Error && error.message.length > 0 ? error.message : t('common.failed')
        setActionError(message)
        toastFailure(message)
    }

    const setMutation = useMutation({
        mutationFn: ({ action, key }: { action: 'grant' | 'revoke'; key: string }) =>
            optionsAdminService.setPublicKey(action, key),
        onSuccess: async (_result, variables) => {
            setActionError(null)
            await queryClient.invalidateQueries({ queryKey: ['options'] })
            toastSuccess(variables.action === 'grant' ? t('options.toast.granted') : t('options.toast.revoked'))
        },
        onError: handleError,
    })

    return {
        keys: query.data?.keys ?? [],
        isLoading: query.isLoading,
        error: query.error instanceof Error ? query.error.message : null,
        actionError,
        isSubmitting: setMutation.isPending,
        clearActionError: () => setActionError(null),
        grant: (key) => setMutation.mutate({ action: 'grant', key }),
        revoke: (key) => setMutation.mutate({ action: 'revoke', key }),
    }
}
