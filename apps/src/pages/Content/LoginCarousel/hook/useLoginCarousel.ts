/**
 * 登录轮播组合器：合并列表查询与展示元数据写操作。
 * 复用约定：页面仅解构本 Hook 结果，子组件通过 props 接收数据与回调。
 * 关键约束：所有写操作统一失效 ['content'] 缓存，确保前台公开轮播与文章列表同步刷新。
 */
'use client'

import { useLoginCarouselMutations } from './useLoginCarouselMutations'
import { useLoginCarouselQuery } from './useLoginCarouselQuery'
import type { UseLoginCarouselResult } from '../LoginCarousel.types'

export const useLoginCarousel = (): UseLoginCarouselResult => {
    const query = useLoginCarouselQuery()
    const mutations = useLoginCarouselMutations(query.items)
    return { ...query, ...mutations }
}
