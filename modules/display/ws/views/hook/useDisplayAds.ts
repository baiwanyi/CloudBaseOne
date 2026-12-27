/**
 * 外向屏轮播管理 Hook：以 TanStack Query 统一管理配置列表、保存与删除。
 * 复用约定：服务端交互封装在 display-ads.service，变更后失效 display 查询键；不在页面内直接请求。
 * 关键约束：自定义 Hook 不返回 JSX；所有异常以中文文案透出给页面提示。
 */
'use client'

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { DisplayPlaylist } from '../../../../../cloudfunctions/display/display.contracts'
import {
    deleteDisplayPlaylist,
    listDisplayPlaylists,
    saveDisplayPlaylist,
    type DisplayPlaylistSaveInput,
} from '../display-ads.service'

const QUERY_KEY = ['display', 'playlists', 'list'] as const

export interface UseDisplayAdsResult {
    playlists: DisplayPlaylist[]
    isLoading: boolean
    error: string | null
    isSaving: boolean
    save: (input: DisplayPlaylistSaveInput) => Promise<void>
    remove: (id: number) => Promise<void>
}

/** 轮播配置列表及写操作入口 */
export function useDisplayAds(): UseDisplayAdsResult {
    const queryClient = useQueryClient()
    const query = useQuery({
        queryKey: QUERY_KEY,
        queryFn: listDisplayPlaylists,
    })
    const invalidate = async (): Promise<void> => {
        await queryClient.invalidateQueries({ queryKey: ['display'] })
    }
    const saveMutation = useMutation({
        mutationFn: saveDisplayPlaylist,
        onSuccess: () => void invalidate(),
    })
    const removeMutation = useMutation({
        mutationFn: deleteDisplayPlaylist,
        onSuccess: () => void invalidate(),
    })

    return {
        playlists: query.data ?? [],
        isLoading: query.isLoading,
        error: query.error instanceof Error ? query.error.message : null,
        isSaving: saveMutation.isPending || removeMutation.isPending,
        save: async (input: DisplayPlaylistSaveInput): Promise<void> => {
            await saveMutation.mutateAsync(input)
        },
        remove: async (id: number): Promise<void> => {
            await removeMutation.mutateAsync(id)
        },
    }
}
