/**
 * 配置历史 Hook：按配置键读取历史记录并执行回滚确认与提交。
 * 复用约定：数据与写入经 optionsAdminService，成功后失效 options 查询缓存（含历史列表）。
 * 关键约束：回滚目标绑定当前配置键，切换配置时旧目标不可用；无旧值的历史项不提供回滚。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { optionsAdminService, type OptionHistoryItem } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'

export interface UseOptionHistoryResult {
    items: OptionHistoryItem[]
    isLoading: boolean
    error: string | null
    rollbackTarget: OptionHistoryItem | null
    setRollbackTarget: (item: OptionHistoryItem | null) => void
    handleRollback: () => void
    isRollingBack: boolean
}

export const useOptionHistory = (optionKey: string | null): UseOptionHistoryResult => {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const [rollbackTarget, setRollbackTarget] = useState<OptionHistoryItem | null>(null)
    const query = useQuery({
        queryKey: ['options', 'history', optionKey ?? '', 'list'],
        queryFn: ({ signal }) => optionsAdminService.history(optionKey ?? undefined, 50, 0, { signal }),
        enabled: optionKey !== null,
    })
    const rollbackMutation = useMutation({
        mutationFn: (historyId: number) => optionsAdminService.rollback(historyId),
        onSuccess: async (result) => {
            setRollbackTarget(null)
            await queryClient.invalidateQueries({ queryKey: ['options'] })
            toastSuccess(
                result.changed
                    ? t('options.toast.rolledBack', { version: result.option.version })
                    : t('options.toast.rollbackNoChange'),
            )
        },
        onError: (error: unknown) => {
            const message =
                error instanceof Error && error.message.length > 0 ? error.message : t('options.toast.rollbackFailed')
            toastFailure(message)
        },
    })
    const activeTarget = rollbackTarget !== null && rollbackTarget.key === optionKey ? rollbackTarget : null
    const handleRollback = (): void => {
        if (activeTarget !== null) rollbackMutation.mutate(activeTarget.id)
    }
    return {
        items: query.data?.list ?? [],
        isLoading: query.isLoading,
        error: query.error instanceof Error ? query.error.message : null,
        rollbackTarget: activeTarget,
        setRollbackTarget,
        handleRollback,
        isRollingBack: rollbackMutation.isPending,
    }
}
