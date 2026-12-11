/**
 * 值防抖 Hook，延迟返回稳定后的输入值。
 * 复用约定：用于搜索框与高频输入场景，不负责请求取消。
 * 关键约束：依赖变化时清理旧定时器，避免过期值回写。
 */
'use client'

import { useEffect, useState } from 'react'

export const useDebounce = <T>(value: T, delay: number): T => {
    const [debouncedValue, setDebouncedValue] = useState<T>(value)

    useEffect(() => {
        const timer = setTimeout(() => setDebouncedValue(value), delay)
        return () => clearTimeout(timer)
    }, [value, delay])

    return debouncedValue
}
