/**
 * 评价与搜索发现分包页：展示已审核公开评价与搜索热词，提供分类检索入口。
 * 复用约定：仅调用已就绪公开端点 /product/public/reviews/list 与 /content/public/search/hot。
 * 关键约束：不回显待审核或敏感词原文；顾客评价创建端点待 A10 落地后接入。
 */
import { fetchHotWords, fetchPublicReviews } from '../../../services/mall/review'

Page({
    data: { spuId: '', orderId: '', items: [], hotWords: [], keyword: '', message: '' },
    onLoad(options) {
        this.setData({ spuId: options.spuId || '', orderId: options.orderId || '' })
        this.load()
    },
    async load() {
        try {
            const [reviews, hot] = await Promise.all([
                this.data.spuId
                    ? fetchPublicReviews(Number(this.data.spuId))
                    : Promise.resolve({ items: [] }),
                fetchHotWords(10),
            ])
            this.setData({ items: reviews.items || [], hotWords: hot.items || [] })
        } catch (error) {
            this.setData({ message: error.message })
        }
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
})
