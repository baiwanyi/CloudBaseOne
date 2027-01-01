/**
 * 数据快照只读查询 Hook：管理分页、列表与详情查询及详情弹窗状态。
 * 复用约定：分页由 usePagination 管理，queryKey 遵循 [resource, ...params, 'list' | 'detail']；请求经 snapshotService 访问受权限保护的 /system/snapshots。
 * 关键约束：列表空值兜底为空数组，总页数由 getTotalPages 计算；详情仅在选中快照后查询。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from '@apps/hooks'
import { usePagination } from '@apps/hooks/usePagination'
import { snapshotService } from '@apps/services'
import type { DataSnapshotDto } from '@packages/contracts'

const SNAPSHOT_PAGE_SIZE = 20

function messageOf(error: unknown, fallback: string): string | null {
    if (error === null || error === undefined) return null
    return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

/** useSnapshotsQuery 返回值 */
export interface UseSnapshotsQueryResult {
    readonly page: number
    readonly setPage: (page: number) => void
    readonly totalPages: number
    readonly list: readonly DataSnapshotDto[]
    readonly total: number
    readonly isLoading: boolean
    readonly error: string | null
    readonly refresh: () => void
    readonly isDetailOpen: boolean
    readonly detail: DataSnapshotDto | null
    readonly isDetailLoading: boolean
    readonly detailError: string | null
    readonly openDetail: (id: number) => void
    readonly closeDetail: () => void
}

/** 快照列表与详情只读查询 */
export function useSnapshotsQuery(): UseSnapshotsQueryResult {
    const { t } = useTranslation()
    const { page, setPage, getTotalPages, pageSize } = usePagination(1, SNAPSHOT_PAGE_SIZE)
    const [detailId, setDetailId] = useState<number | null>(null)

    const listQuery = useQuery({
        queryKey: ['snapshots', 'list', page],
        queryFn: ({ signal }) => snapshotService.list({ page, pageSize }, signal),
    })

    const detailQuery = useQuery({
        queryKey: ['snapshots', 'detail', detailId],
        queryFn: ({ signal }) => snapshotService.detail(detailId ?? 0, signal),
        enabled: detailId !== null,
    })

    const total = listQuery.data?.total ?? 0

    return {
        page,
        setPage,
        totalPages: getTotalPages(total),
        list: listQuery.data?.list ?? [],
        total,
        isLoading: listQuery.isLoading,
        error: messageOf(listQuery.error, t('snapshots.toast.listFailed')),
        refresh: () => void listQuery.refetch(),
        isDetailOpen: detailId !== null,
        detail: detailQuery.data ?? null,
        isDetailLoading: detailId !== null && detailQuery.isLoading,
        detailError: messageOf(detailQuery.error, t('snapshots.toast.detailFailed')),
        openDetail: setDetailId,
        closeDetail: () => setDetailId(null),
    }
}
