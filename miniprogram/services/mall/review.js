/**
 * 评价与搜索发现服务封装：公开已审核评价列表与搜索热词。
 * 复用约定：经 postPublic 调用 /product/public/reviews/list 与 /content/public/search/hot。
 * 关键约束：仅展示已审核评价，不回显待审核或敏感词原文。
 */
import { postPublic } from '../../utils/request'
import { customerAuth } from './customer'

export function fetchPublicReviews(spuId) {
    return postPublic('/product/public/reviews/list', { spuId })
}

export function fetchHotWords(limit = 10) {
    return postPublic('/content/public/search/hot', { limit })
}

export async function createReview(payload) {
    const auth = await customerAuth()
    return postPublic('/product/public/mall/reviews/create', { ...auth, ...payload })
}

export async function followUpReview(payload) {
    const auth = await customerAuth()
    return postPublic('/product/public/mall/reviews/follow-up', { ...auth, ...payload })
}
