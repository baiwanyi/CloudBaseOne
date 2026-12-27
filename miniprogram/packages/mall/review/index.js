/**
 * 评价与搜索发现分包页：展示已审核公开评价与搜索热词，提供分类检索入口。
 * 复用约定：仅调用已就绪公开端点 /product/public/reviews/list 与 /content/public/search/hot。
 * 关键约束：不回显待审核或敏感词原文；顾客评价创建端点待 A10 落地后接入。
 */
import { getSceneToken } from '../../../utils/scene'
import { fetchFavorites, fetchViewHistory } from '../../../services/mall/discovery'
import { createReview, fetchHotWords, fetchPublicReviews, followUpReview } from '../../../services/mall/review'

Page({
    data: {
        spuId: '', orderId: '', skuId: '', reviewId: '', rating: 5, content: '',
        items: [], hotWords: [], favorites: [], history: [], keyword: '', message: '', isLoading: false,
    },
    onLoad(options) {
        this.setData({
            spuId: options.spuId || '',
            orderId: options.orderId || '',
            skuId: options.skuId || '',
            reviewId: options.reviewId || '',
        })
        this.load()
    },
    async load() {
        try {
            const [reviews, hot, favorites, history] = await Promise.all([
                this.data.spuId
                    ? fetchPublicReviews(Number(this.data.spuId))
                    : Promise.resolve({ items: [] }),
                fetchHotWords(10),
                getSceneToken()
                    ? fetchFavorites({ refType: 'SPU', pageSize: 20 }).catch(() => ({ items: [] }))
                    : Promise.resolve({ items: [] }),
                getSceneToken()
                    ? fetchViewHistory(20).catch(() => [])
                    : Promise.resolve([]),
            ])
            this.setData({
                items: reviews.items || [],
                hotWords: hot.items || [],
                favorites: favorites.items || [],
                history: Array.isArray(history) ? history : history.items || [],
            })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    handleOpenRef(event) {
        const refId = event.currentTarget.dataset.refId
        if (refId) wx.navigateTo({ url: `/pages/mall/detail/detail?spuId=${refId}` })
    },
    handleKeyword(event) {
        this.setData({ keyword: event.detail.value })
    },
    handleSearch() {
        wx.navigateTo({ url: `/packages/mall/category/index?keyword=${encodeURIComponent(this.data.keyword)}` })
    },
    handleHotWord(event) {
        const keyword = event.currentTarget.dataset.keyword
        wx.navigateTo({ url: `/packages/mall/category/index?keyword=${encodeURIComponent(keyword)}` })
    },
    handleRating(event) {
        this.setData({ rating: Number(event.detail.value) })
    },
    handleContent(event) {
        this.setData({ content: event.detail.value })
    },
    async handleSubmitReview() {
        if (!this.data.content.trim()) {
            this.setData({ message: '请填写评价内容' })
            return
        }
        this.setData({ isLoading: true, message: '' })
        try {
            if (this.data.reviewId) {
                await followUpReview({ reviewId: Number(this.data.reviewId), content: this.data.content.trim() })
                this.setData({ message: '追评已提交' })
            } else {
                await createReview({
                    orderId: Number(this.data.orderId),
                    spuId: Number(this.data.spuId),
                    skuId: Number(this.data.skuId),
                    rating: this.data.rating,
                    content: this.data.content.trim(),
                })
                this.setData({ message: '评价已提交，待审核' })
            }
            this.setData({ content: '', isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
})
