/**
 * 内容管理页组合器：合并查询与写操作接口，并协调当前内容类型与详情打开逻辑。
 * 复用约定：调用 useContentQuery 与 useContentMutations，返回类型由子 Hook 结果类型组合而成。
 * 关键约束：子 Hook 之间不互相导入；详情读取失败时显式反馈，不静默关闭弹窗。
 */
'use client'

import { useState } from 'react'
import type { AdminPostItem, PostType } from '@packages/contracts'
import { useContentMutations } from './useContentMutations'
import { useContentQuery } from './useContentQuery'
import type { UseContentMutationsResult } from './useContentMutations'
import type { UseContentQueryResult } from './useContentQuery'

export type UseContentResult = {
    postType: PostType
    setPostType: (value: PostType) => void
    openEdit: (item: AdminPostItem) => Promise<void>
} & Omit<UseContentQueryResult, 'getDetail'>
  & Omit<UseContentMutationsResult, 'openEdit' | 'setActionError'>

export const useContent = (): UseContentResult => {
    const [postType, setPostTypeState] = useState<PostType>('post')
    const query = useContentQuery(postType)
    const mutations = useContentMutations()

    const setPostType = (value: PostType): void => {
        setPostTypeState(value)
        query.resetPage()
        mutations.close()
    }

    const openEdit = async (item: AdminPostItem): Promise<void> => {
        mutations.setActionError(null)
        const detail = await query.getDetail(item.id)
        if (detail === null) {
            mutations.setActionError('获取内容详情失败')
            return
        }
        mutations.openEdit(detail, postType)
    }

    return {
        ...query,
        ...mutations,
        postType,
        setPostType,
        openEdit,
    }
}
