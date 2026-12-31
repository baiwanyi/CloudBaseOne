/**
 * 最新值引用 Hook：把随渲染变化的回调或状态同步进 ref，供稳定回调读取最新值。
 * 复用约定：替代「useRef 初始值 + useEffect 同步」的重复写法，调用方按普通 ref 读取 current；
 * 引用地址恒定、仅 current 随 value 更新，可安全放入 useCallback 依赖数组。
 * 关键约束：同步发生在提交之后，同一渲染周期内需要待定值时仍由调用方显式传入。
 */
'use client'

import { useEffect, useRef } from 'react'
import type { RefObject } from 'react'

export const useLatestRef = <T>(value: T): RefObject<T> => {
    const ref = useRef(value)

    useEffect(() => {
        ref.current = value
    }, [value])

    return ref
}
