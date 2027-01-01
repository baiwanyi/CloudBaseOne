/**
 * 文件写操作 Hook：封装文件删除 mutation、错误提示与等待态汇总。
 * 复用约定：写操作经 @apps/services 的 fileService，成功后按 ['file-files'] 资源前缀失效缓存；删除确认由调用方承载。
 * 关键约束：onSuccess 先失效缓存再提示成功；onError 展示原始错误信息；删除被引用文件时服务端返回 409。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from '@apps/hooks'
import { fileService } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'
import { toErrorDetail, toErrorText } from '@packages/shared-utils/errorText'

export interface UseFilesMutationsResult {
    handleRemoveFile: (id: number) => Promise<boolean>
    isDeleting: boolean
}

export const useFilesMutations = (): UseFilesMutationsResult => {
    const { t } = useTranslation()
    const queryClient = useQueryClient()
    const deleteMutation = useMutation({
        mutationFn: (id: number) => fileService.remove(id),
        onSuccess: async () => {
            await queryClient.invalidateQueries({ queryKey: ['file-files'] })
            toastSuccess(t('files.toast.deleted'))
        },
        onError: (error: unknown) => {
            toastFailure(toErrorDetail(toErrorText(error), t('common.failed')))
        },
    })

    const handleRemoveFile = async (id: number): Promise<boolean> => {
        try {
            await deleteMutation.mutateAsync(id)
            return true
        } catch {
            // onError 已展示原始错误信息，此处返回失败标记供组合器决定是否校正页码
            return false
        }
    }

    return {
        handleRemoveFile,
        isDeleting: deleteMutation.isPending,
    }
}
