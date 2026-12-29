/**
 * 日志导出操作 Hook：封装 CSV 请求、浏览器下载与导出错误状态。
 * 复用约定：接收查询 Hook 计算的筛选条件，导出请求经 systemService，错误经 Toast 与页面消息展示。
 * 关键约束：导出为只读下载并携带服务端确认标记，不修改缓存；错误须保留原始文案并展示。
 */
'use client'

import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { systemService, type LogQueryInput } from '@apps/services'
import { toastFailure, toastSuccess } from '@packages/components/Toast'

/** useOperationLogsMutations 返回值 */
export interface UseOperationLogsMutationsResult {
    readonly exportError: string | null
    readonly isExporting: boolean
    readonly exportCsv: () => void
}

/** 日志 CSV 导出编排 */
export function useOperationLogsMutations(queryInput: LogQueryInput): UseOperationLogsMutationsResult {
    const [exportError, setExportError] = useState<string | null>(null)

    const exportMutation = useMutation({
        mutationFn: () => systemService.exportCsv(queryInput),
        onSuccess: (result) => {
            setExportError(null)
            const blob = new Blob([`\uFEFF${result.csv}`], { type: 'text/csv;charset=utf-8' })
            const url = URL.createObjectURL(blob)
            const link = document.createElement('a')
            link.href = url
            link.download = result.filename
            link.click()
            URL.revokeObjectURL(url)
            toastSuccess('导出成功')
        },
        onError: (err: unknown) => {
            const message = err instanceof Error && err.message.length > 0 ? err.message : '导出失败，请稍后重试'
            setExportError(message)
            toastFailure(message)
        },
    })

    return {
        exportError,
        isExporting: exportMutation.isPending,
        exportCsv: () => exportMutation.mutate(),
    }
}
