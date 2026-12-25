/**
 * 内容管理页组合器：合并列表查询与写操作接口，并协调当前内容类型。
 * 复用约定：调用 useContentQuery 与 useContentMutations，返回类型由子 Hook 结果类型组合而成。
 * 关键约束：子 Hook 之间不互相导入；切换内容类型时重置分页与页面错误。
 */
'use client'

import { useState } from 'react'
import type { PostType } from '@packages/contracts'
import { useContentMutations } from './useContentMutations'
import { useContentQuery } from './useContentQuery'
import type { UseContentMutationsResult } from './useContentMutations'
import type { UseContentQueryResult } from './useContentQuery'

export type UseContentResult = {
    postType: PostType
    setPostType: (value: PostType) => void
} & UseContentQueryResult & UseContentMutationsResult

export const useContent = (): UseContentResult => {
    const [postType, setPostTypeState] = useState<PostType>('post')
    const query = useContentQuery(postType)
    const mutations = useContentMutations()

    const setPostType = (value: PostType): void => {
        setPostTypeState(value)
        query.resetPage()
        mutations.setActionError(null)
    }

    return {
        ...query,
        ...mutations,
        postType,
        setPostType,
    }
}
