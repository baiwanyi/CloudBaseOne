/**
 * 配置连接测试 Hook：调用服务端连接测试端点并管理提交与错误状态。
 * 复用约定：请求经 optionsAdminService.testConnection，错误文案来自服务端业务包络。
 * 关键约束：失败返回 null 供弹窗保留输入；支持重置以清除上一次错误与结果。
 */
'use client'

import { useMutation } from '@tanstack/react-query'
import { optionsAdminService, type TestConnectionResult } from '@apps/services'

export interface UseTestConnectionResult {
    testConnection: (url: string) => Promise<TestConnectionResult | null>
    isTesting: boolean
    error: string | null
    reset: () => void
}

export const useTestConnection = (): UseTestConnectionResult => {
    const mutation = useMutation({
        mutationFn: (url: string) => optionsAdminService.testConnection(url),
    })
    const testConnection = async (url: string): Promise<TestConnectionResult | null> => {
        try {
            return await mutation.mutateAsync(url)
        } catch {
            return null
        }
    }
    return {
        testConnection,
        isTesting: mutation.isPending,
        error: mutation.error instanceof Error && mutation.error.message.length > 0 ? mutation.error.message : null,
        reset: () => mutation.reset(),
    }
}
