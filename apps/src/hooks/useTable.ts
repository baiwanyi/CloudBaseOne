/**
 * 通用表格状态 Hook，集中管理分页、排序、搜索与筛选条件。
 * 复用约定：params 可直接作为列表查询参数，total 由调用方回填。
 * 关键约束：变更搜索或筛选条件时重置到第一页；总页数至少为 1。
 */
'use client'

import { useCallback, useMemo, useState } from 'react'

interface UseTableOptions {
    defaultPageSize?: number
    defaultSortBy?: string
    defaultSortOrder?: 'asc' | 'desc'
}

export function useTable(options: UseTableOptions = {}) {
    const {
        defaultPageSize = 20,
        defaultSortBy,
        defaultSortOrder = 'desc',
    } = options

    const [page, setPage] = useState(1)
    const [sortBy, setSortBy] = useState(defaultSortBy)
    const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>(defaultSortOrder)
    const [keyword, setKeyword] = useState('')
    const [filters, setFilters] = useState<Record<string, string>>({})
    const [total, setTotal] = useState(0)

    const setSort = useCallback((field: string | undefined) => {
        if (!field) {
            setSortBy(undefined)
            return
        }
        setSortBy(field)
        setSortOrder((prev) =>
            sortBy === field ? (prev === 'asc' ? 'desc' : 'asc') : 'desc',
        )
        setPage(1)
    }, [sortBy])

    const search = useCallback((kw: string) => {
        setKeyword(kw)
        setPage(1)
    }, [])

    const setFilter = useCallback((key: string, value: string) => {
        setFilters((prev) => ({ ...prev, [key]: value }))
        setPage(1)
    }, [])

    const clearFilters = useCallback(() => {
        setFilters({})
        setPage(1)
    }, [])

    const reset = useCallback(() => {
        setPage(1)
        setKeyword('')
        setFilters({})
        setSortBy(undefined)
        setSortOrder('desc')
    }, [])

    const params = useMemo(() => ({
        page,
        pageSize: defaultPageSize,
        ...(sortBy ? { sortBy, sortOrder } : {}),
        ...(keyword ? { keyword } : {}),
        ...(Object.keys(filters).length > 0 ? { filters: JSON.stringify(filters) } : {}),
    }), [page, defaultPageSize, sortBy, sortOrder, keyword, filters])

    const totalPages = useMemo(
        () => Math.max(1, Math.ceil(total / defaultPageSize)),
        [total, defaultPageSize],
    )

    return {
        page,
        pageSize: defaultPageSize,
        sortBy,
        sortOrder,
        keyword,
        filters,
        total,
        totalPages,
        params,
        setPage,
        setSort,
        search,
        setFilter,
        clearFilters,
        setTotal,
        reset,
    }
}
