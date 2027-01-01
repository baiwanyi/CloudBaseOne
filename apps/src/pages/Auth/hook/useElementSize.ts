/**
 * 元素尺寸监听 Hook：通过 ResizeObserver 返回取整后的宽高，不支持时回退为一次性测量。
 * 复用约定：由调用方把返回的 ref 挂到待测元素上，尺寸类型复用 BackgroundSize。
 * 关键约束：尺寸取整并做等值比较，避免亚像素变化触发重渲染；卸载时断开观察防止泄漏。
 */
'use client'

import { useEffect, useRef, useState, type RefObject } from 'react'
import { EMPTY_SIZE, type BackgroundSize } from '../utils/triangleBackground'

interface ElementSizeResult {
    readonly ref: RefObject<HTMLDivElement | null>
    readonly size: BackgroundSize
}

export function useElementSize(): ElementSizeResult {
    const elementRef = useRef<HTMLDivElement>(null)
    const [size, setSize] = useState<BackgroundSize>(EMPTY_SIZE)

    useEffect(() => {
        const element = elementRef.current
        if (element === null) return
        const updateSize = (width: number, height: number): void => {
            const nextWidth = Math.ceil(width)
            const nextHeight = Math.ceil(height)
            setSize((previous) =>
                previous.width === nextWidth && previous.height === nextHeight
                    ? previous
                    : { width: nextWidth, height: nextHeight },
            )
        }
        if (typeof ResizeObserver === 'undefined') {
            const { width, height } = element.getBoundingClientRect()
            updateSize(width, height)
            return
        }
        const observer = new ResizeObserver((entries) => {
            const entry = entries[0]
            if (entry === undefined) return
            updateSize(entry.contentRect.width, entry.contentRect.height)
        })
        observer.observe(element)
        return () => observer.disconnect()
    }, [])

    return { ref: elementRef, size }
}
