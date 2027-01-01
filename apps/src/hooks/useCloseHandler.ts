/**
 * 弹窗关闭适配 Hook：把 Dialog 的 onOpenChange 收敛为仅在关闭时执行清理回调。
 * 复用约定：供受控 Dialog / AlertDialog 的 onOpenChange 使用，清理动作由调用方传入。
 * 关键约束：返回的回调引用恒定，调用方可传内联函数；最新 onClose 经 ref 同步，仅在 open 为 false 时触发。
 */
'use client'

import { useCallback, useEffect, useRef } from 'react'

export function useCloseHandler(onClose: () => void): (open: boolean) => void {
    const onCloseRef = useRef(onClose)

    useEffect(() => {
        onCloseRef.current = onClose
    }, [onClose])

    return useCallback((open: boolean): void => {
        if (!open) onCloseRef.current()
    }, [])
}
