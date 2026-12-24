/**
 * 系统配置写操作防重入 Hook：统一收敛提交状态与失败反馈。
 * 复用约定：接收与 useOptionsAdmin 一致的写操作结果契约，成功时执行可选回调，失败时暴露错误文案。
 * 关键约束：同一时刻仅允许一个写操作在途，避免重复创建与非幂等版本冲突。
 */
'use client'

import { useState } from 'react'

interface MutationResult {
    ok: boolean
    error: string | null
}

export interface UseOptionSubmitResult {
    isSubmitting: boolean
    actionError: string | null
    clearError: () => void
    run: (task: () => Promise<MutationResult>, onSuccess?: () => void) => Promise<void>
}

export function useOptionSubmit(): UseOptionSubmitResult {
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [actionError, setActionError] = useState<string | null>(null)

    const clearError = (): void => setActionError(null)

    const run = async (task: () => Promise<MutationResult>, onSuccess?: () => void): Promise<void> => {
        if (isSubmitting) return
        setActionError(null)
        setIsSubmitting(true)
        try {
            const result = await task()
            if (!result.ok) {
                setActionError(result.error)
                return
            }
            onSuccess?.()
        } finally {
            setIsSubmitting(false)
        }
    }

    return { isSubmitting, actionError, clearError, run }
}
