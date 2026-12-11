/**
 * 删除确认状态 Hook，管理待删除目标与确认动作。
 * 复用约定：由调用方提供删除实现，Hook 只维护弹窗状态。
 * 关键约束：目标为空时不得触发删除回调。
 */
'use client'

import { useCallback, useState } from 'react'

export function useDeleteConfirm<T>(
    deleteFn: (item: T) => void,
    options?: { onSuccess?: () => void },
) {
    const [target, setTarget] = useState<T | null>(null)

    const handleDelete = useCallback(() => {
        if (target != null) {
            deleteFn(target)
            options?.onSuccess?.()
        }
    }, [target, deleteFn, options])

    const close = useCallback(() => setTarget(null), [])

    return { target, setTarget, handleDelete, open: target !== null, close }
}
