/**
 * 数据快照 Hook：以 TanStack Query 管理快照列表、详情、创建与删除。
 * 复用约定：queryKey 遵循 [resource, ...params, 'list'|'detail']；请求经 snapshotService 访问受权限保护的 /system/snapshots。
 * 关键约束：创建与删除成功后失效快照缓存并 toast 提示；失败返回 false 由弹窗保留输入。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { toast } from 'sonner'
import { snapshotService } from '@apps/services'
import type { DataSnapshotDto, SnapshotCreateInput } from '@packages/contracts'

const PAGE_SIZE = 20

export interface UseSnapshotsResult {
    readonly page: number
    readonly setPage: (page: number) => void
    readonly list: readonly DataSnapshotDto[]
    readonly total: number
    readonly isLoading: boolean
    readonly error: string | null
    readonly refresh: () => void
    readonly isCreating: boolean
    readonly createError: string | null
    readonly create: (input: SnapshotCreateInput) => Promise<boolean>
    readonly resetCreateError: () => void
    readonly isDeleting: boolean
    readonly deleteError: string | null
    readonly remove: (id: number) => Promise<boolean>
    readonly resetDeleteError: () => void
    readonly isDetailOpen: boolean
    readonly detail: DataSnapshotDto | null
    readonly isDetailLoading: boolean
    readonly detailError: string | null
    readonly openDetail: (id: number) => void
    readonly closeDetail: () => void
}

function messageOf(error: unknown, fallback: string): string | null {
    if (error === null || error === undefined) return null
    return error instanceof Error && error.message.length > 0 ? error.message : fallback
}

export function useSnapshots(): UseSnapshotsResult {
    const queryClient = useQueryClient()
    const [page, setPage] = useState(1)
    const [detailId, setDetailId] = useState<number | null>(null)

    const listQuery = useQuery({
        queryKey: ['snapshots', 'list', page],
        queryFn: ({ signal }) => snapshotService.list({ page, pageSize: PAGE_SIZE }, signal),
    })

    const detailQuery = useQuery({
        queryKey: ['snapshots', 'detail', detailId],
        queryFn: ({ signal }) => snapshotService.detail(detailId ?? 0, signal),
        enabled: detailId !== null,
    })

    const createMutation = useMutation({
        mutationFn: (input: SnapshotCreateInput) => snapshotService.create(input),
        onSuccess: async () => {
            toast.success('快照创建成功')
            await queryClient.invalidateQueries({ queryKey: ['snapshots'] })
        },
        onError: (error) => {
            toast.error(error instanceof Error && error.message.length > 0 ? error.message : '快照创建失败')
        },
    })

    const deleteMutation = useMutation({
        mutationFn: (id: number) => snapshotService.remove(id),
        onSuccess: async () => {
            toast.success('快照已删除')
            await queryClient.invalidateQueries({ queryKey: ['snapshots'] })
        },
        onError: (error) => {
            toast.error(error instanceof Error && error.message.length > 0 ? error.message : '快照删除失败')
        },
    })

    const create = async (input: SnapshotCreateInput): Promise<boolean> => {
        try {
            await createMutation.mutateAsync(input)
            return true
        } catch {
            return false
        }
    }

    const remove = async (id: number): Promise<boolean> => {
        try {
            await deleteMutation.mutateAsync(id)
            return true
        } catch {
            return false
        }
    }

    return {
        page,
        setPage,
        list: listQuery.data?.list ?? [],
        total: listQuery.data?.total ?? 0,
        isLoading: listQuery.isLoading,
        error: messageOf(listQuery.error, '获取快照列表失败'),
        refresh: () => void listQuery.refetch(),
        isCreating: createMutation.isPending,
        createError: messageOf(createMutation.error, '快照创建失败'),
        create,
        resetCreateError: () => createMutation.reset(),
        isDeleting: deleteMutation.isPending,
        deleteError: messageOf(deleteMutation.error, '快照删除失败'),
        remove,
        resetDeleteError: () => deleteMutation.reset(),
        isDetailOpen: detailId !== null,
        detail: detailQuery.data ?? null,
        isDetailLoading: detailId !== null && detailQuery.isLoading,
        detailError: messageOf(detailQuery.error, '获取快照详情失败'),
        openDetail: (id) => setDetailId(id),
        closeDetail: () => setDetailId(null),
    }
}
