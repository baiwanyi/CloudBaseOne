/**
 * 内容列表页组合器：按固定内容类型合并列表查询与写操作接口。
 * 复用约定：调用 useContentQuery 与 useContentMutations，返回类型由子 Hook 结果类型组合而成。
 * 关键约束：内容类型由路由决定，子 Hook 之间不互相导入。
 */
'use client'

import type { PostType } from '@packages/contracts'
import { useContentMutations } from './useContentMutations'
import { useContentQuery } from './useContentQuery'
import type { UseContentMutationsResult } from './useContentMutations'
import type { UseContentQueryResult } from './useContentQuery'

export type UseContentResult = UseContentQueryResult & UseContentMutationsResult

export const useContent = (postType: PostType): UseContentResult => ({
    ...useContentQuery(postType),
    ...useContentMutations(),
})
