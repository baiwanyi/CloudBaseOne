/**
 * 通用分页状态 Hook，维护页码、每页条数与总页数计算。
 * 复用约定：调用方传入 pageSize，Hook 不读取业务系统配置。
 * 关键约束：页码从 1 开始，总页数至少为 1。
 */
'use client'

import { useCallback, useState } from 'react'

export function usePagination(initialPage = 1, pageSize = 20) {
    const [page, setPage] = useState(initialPage)

    const getTotalPages = useCallback(
        (total: number): number => Math.max(1, Math.ceil(total / pageSize)),
        [pageSize],
    )

    const reset = useCallback(() => setPage(1), [])

    return { page, setPage, getTotalPages, pageSize, reset }
}
