/**
 * 配置导入导出 Hook：导出下载 JSON 文件，导入批量配置并失效配置缓存。
 * 复用约定：经 optionsAdminService 调用 /options/admin/export 与 /options/admin/import，错误经 toast 展示。
 * 关键约束：导出为前端 Blob 下载；导入失败返回 null 供弹窗保持输入，成功刷新 options 查询缓存。
 */
'use client'

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { optionsAdminService, type OptionImportResult } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'

export interface UseOptionsTransferResult {
    handleExport: () => void
    isExporting: boolean
    importItems: (items: readonly unknown[]) => Promise<OptionImportResult | null>
    isImporting: boolean
}

function downloadJson(filename: string, data: unknown): void {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.append(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
}

function errorMessage(error: unknown, fallback: string): string {
    return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

export const useOptionsTransfer = (): UseOptionsTransferResult => {
    const queryClient = useQueryClient()
    const exportMutation = useMutation({
        mutationFn: () => optionsAdminService.exportAll(),
        onSuccess: (result) => {
            downloadJson('options-export.json', result)
            toastSuccess(`已导出 ${result.items.length} 项配置`)
        },
        onError: (error: unknown) => toastFailure(errorMessage(error, '导出配置失败')),
    })
    const importMutation = useMutation({
        mutationFn: (items: readonly unknown[]) => optionsAdminService.importItems(items),
        onSuccess: async (result) => {
            await queryClient.invalidateQueries({ queryKey: ['options'] })
            toastSuccess(`导入完成：新增 ${result.created}，更新 ${result.updated}，未变化 ${result.unchanged}`)
        },
        onError: (error: unknown) => toastFailure(errorMessage(error, '导入配置失败')),
    })
    const importItems = async (items: readonly unknown[]): Promise<OptionImportResult | null> => {
        try {
            return await importMutation.mutateAsync(items)
        } catch {
            return null
        }
    }
    return {
        handleExport: () => exportMutation.mutate(),
        isExporting: exportMutation.isPending,
        importItems,
        isImporting: importMutation.isPending,
    }
}
