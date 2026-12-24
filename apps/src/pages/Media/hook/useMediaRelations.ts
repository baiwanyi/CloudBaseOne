/**
 * 媒体引用明细子域 Hook：按当前查看的媒体读取 cms.upload_relations 引用记录。
 * 复用约定：读取经 contentAdminService.mediaRelations，queryKey 遵循资源前缀约定；由组合器统一暴露。
 * 关键约束：仅在选中媒体后发起请求，错误保留原文，关闭弹窗清空目标。
 */
'use client'

import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { contentAdminService } from '@apps/services'
import type { MediaItem, UploadRelationRef } from '@packages/contracts'
import { toErrorText } from '@packages/shared-utils/errorText'
import { MEDIA_RESOURCE_KEY } from '../Media.types'

export interface UseMediaRelationsResult {
    relationRefs: UploadRelationRef[]
    isRelationsOpen: boolean
    relationsError: string | null
    handleOpenRelations: (item: MediaItem) => void
    closeRelations: () => void
}

export const useMediaRelations = (): UseMediaRelationsResult => {
    const [relationTarget, setRelationTarget] = useState<MediaItem | null>(null)
    const uploadId = relationTarget?.id ?? 0
    const query = useQuery({
        queryKey: [MEDIA_RESOURCE_KEY, uploadId, 'relations', 'detail'],
        queryFn: ({ signal }) => contentAdminService.mediaRelations(uploadId, { signal }),
        enabled: relationTarget !== null,
    })

    return {
        relationRefs: query.data?.items ?? [],
        isRelationsOpen: relationTarget !== null,
        relationsError: query.error ? toErrorText(query.error) : null,
        handleOpenRelations: (item: MediaItem): void => setRelationTarget(item),
        closeRelations: (): void => setRelationTarget(null),
    }
}
