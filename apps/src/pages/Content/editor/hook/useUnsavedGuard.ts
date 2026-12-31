/**
 * 离开保护 Hook：存在未保存修改时拦截刷新与关闭浏览器，并为页面内返回操作提供确认入口。
 * 复用约定：isDirty 取自编辑器状态，确认文案由调用方传入翻译后的提示语。
 * 关键约束：仅覆盖 beforeunload 与调用方显式调用的 confirmLeave，浏览器前进后退不在此范围；
 * confirmLeave 允许显式传入待定脏状态，配合异步 flush 后判定，避免 setState 尚未生效时漏确认。
 */
'use client'

import { useCallback, useEffect, useRef } from 'react'

export interface UseUnsavedGuardResult {
    confirmLeave: (hasPending?: boolean) => boolean
}

export const useUnsavedGuard = (isDirty: boolean, message: string): UseUnsavedGuardResult => {
    const isDirtyRef = useRef(isDirty)

    useEffect(() => {
        isDirtyRef.current = isDirty
    }, [isDirty])

    useEffect(() => {
        if (!isDirty) return
        const handleBeforeUnload = (event: BeforeUnloadEvent): void => {
            event.preventDefault()
        }
        window.addEventListener('beforeunload', handleBeforeUnload)
        return (): void => {
            window.removeEventListener('beforeunload', handleBeforeUnload)
        }
    }, [isDirty])

    const confirmLeave = useCallback(
        (hasPending = false): boolean => {
            if (!isDirtyRef.current && !hasPending) return true
            return window.confirm(message)
        },
        [message],
    )

    return { confirmLeave }
}
