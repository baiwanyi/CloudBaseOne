/**
 * 无限滚动 Hook：哨兵元素进入视口时触发加载更多。
 * 复用约定：返回 callback ref，由调用方绑定到列表底部元素。
 * 关键约束：通过 ref 持有最新状态，避免 Observer 回调闭包捕获过期值。
 */
'use client'

import { useCallback, useEffect, useRef } from 'react'

interface UseIntersectionObserverOptions {
    hasMore: boolean
    isLoadingMore: boolean
    loadMore: () => void
}

export const useIntersectionObserver = ({
    hasMore,
    isLoadingMore,
    loadMore,
}: UseIntersectionObserverOptions): ((node: HTMLDivElement | null) => void) => {
    const hasMoreRef = useRef(hasMore)
    const isLoadingMoreRef = useRef(isLoadingMore)
    const loadMoreRef = useRef(loadMore)
    const observerRef = useRef<IntersectionObserver | null>(null)

    useEffect(() => {
        hasMoreRef.current = hasMore
        isLoadingMoreRef.current = isLoadingMore
        loadMoreRef.current = loadMore
    })

    return useCallback((node: HTMLDivElement | null) => {
        observerRef.current?.disconnect()
        observerRef.current = null
        if (!node) return

        const observer = new IntersectionObserver(
            (entries) => {
                if (entries[0]?.isIntersecting && hasMoreRef.current && !isLoadingMoreRef.current) {
                    loadMoreRef.current()
                }
            },
            { threshold: 0.1 },
        )
        observer.observe(node)
        observerRef.current = observer
    }, [])
}
