/**
 * 商城分类检索分包页：两级分类、关键词与分页筛选，与首页轻量筛选分工。
 * 复用约定：页面只调用 services/mall 的 fetchCategory 与 services/precache 的 loadCategories。
 * 关键约束：商品与库存实时取，不进预缓存；断点切换保留筛选条件与分页状态。
 */
import { getStore, storeBehavior } from '../../../behaviors/store'
import { reportSummary } from '../../../utils/monitor'
import { handleResponsiveResize } from '../../../utils/responsive'
import { fetchCategory } from '../../../services/mall'
import { loadCategories } from '../../../services/precache'

Page({
    behaviors: [storeBehavior],
    data: {
        sceneCode: '', categories: [], items: [], keyword: '', categoryId: null,
        page: 1, hasMore: false, isLoading: false, isEmpty: false, message: '', breakpoint: 'xs',
    },
    onLoad(options) {
        this.setData({ sceneCode: options.sceneCode || '', keyword: options.keyword || '' })
        loadCategories().then((result) => {
            this.setData({ categories: result?.categories || result?.items || [] })
        }).catch(() => {
            reportSummary('cache_load_failed', { keyHash: 'categories' })
        })
        this.query(1)
    },
    onShow() {
        this.setData({ breakpoint: getStore().responsive?.breakpoint || 'xs' })
    },
    onResize(event) {
        handleResponsiveResize(this, event, (state) => this.setData({ breakpoint: state.breakpoint }))
    },
    onStoreChange(key, value) {
        if (key === 'responsive') this.setData({ breakpoint: value.breakpoint })
    },
    async query(page) {
        this.setData({ isLoading: true, message: '' })
        try {
            const result = await fetchCategory({
                ...(this.data.keyword ? { keyword: this.data.keyword } : {}),
                ...(this.data.categoryId ? { categoryId: this.data.categoryId } : {}),
                page,
                pageSize: 20,
            })
            const items = result.items || []
            this.setData({
                items: page === 1 ? items : [...this.data.items, ...items],
                page,
                hasMore: items.length === 20,
                isEmpty: page === 1 && items.length === 0,
                message: result.empty ? `无匹配商品（${result.emptyReason || 'NO_MATCHED_PRODUCTS'}）` : '',
                isLoading: false,
            })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    handleKeyword(event) {
        this.setData({ keyword: event.detail.value })
    },
    handleSearch() {
        this.query(1)
    },
    handleCategory(event) {
        const categoryId = Number(event.currentTarget.dataset.categoryId)
        this.setData({ categoryId: this.data.categoryId === categoryId ? null : categoryId })
        this.query(1)
    },
    handleRefresh() {
        this.query(1)
    },
    handleLoadMore() {
        if (this.data.hasMore && !this.data.isLoading) this.query(this.data.page + 1)
    },
    handleDetail(event) {
        wx.navigateTo({ url: `/pages/mall/detail/detail?spuId=${event.currentTarget.dataset.spuId}` })
    },
})
