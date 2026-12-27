/**
 * 评价与搜索发现服务封装：公开已审核评价列表与搜索热词。
 * 复用约定：经 postPublic 调用 /product/public/reviews/list 与 /content/public/search/hot。
 * 关键约束：仅展示已审核评价，不回显待审核或敏感词原文。
 */
import { postPublic } from '../../utils/request'

export function fetchPublicReviews(spuId) {
    return postPublic('/product/public/reviews/list', { spuId })
}

export function fetchHotWords(limit = 10) {
    return postPublic('/content/public/search/hot', { limit })
}
