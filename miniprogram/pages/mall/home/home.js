/**
 * 商城首页：解析 MALL 场景码并读取公开商品与分类，提供终端入口。
 * 复用约定：经 postPublic 访问 /scene/public/code/resolve 与 /product/public/mall/*，免会话且不带内部密钥。
 * 关键约束：仅接受 MALL 类型场景码；商品列表与空态严格使用服务端白名单结果。
 */
import { postPublic } from '../../../utils/request'

Page({
    data: { sceneCode: '', categories: [], items: [], keyword: '', message: '', isLoading: false },
    onLoad(options) {
        const code = options.code || options.scene || ''
        if (code) {
            this.bindScene(code)
            return
        }
        this.setData({ sceneCode: wx.getStorageSync('mallSceneCode') || '' })
        this.loadHome()
    },
    async bindScene(code) {
        try {
            const result = await postPublic('/scene/public/code/resolve', { code })
            if (result.item.codeType !== 'MALL') {
                this.setData({ message: '该场景码不是商城码' })
                return
            }
            wx.setStorageSync('mallSceneCode', result.item.code)
            this.setData({ sceneCode: result.item.code })
            await this.loadHome()
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    async loadHome() {
        this.setData({ isLoading: true })
        try {
            const result = await postPublic('/product/public/mall/home', {})
            this.setData({
                categories: result.categories || [],
                items: result.items || [],
                message: result.empty ? `暂无商品（${result.emptyReason || 'NO_MALL_PRODUCTS'}）` : '',
                isLoading: false,
            })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    handleKeyword(event) {
        this.setData({ keyword: event.detail.value })
    },
    async handleSearch() {
        this.setData({ isLoading: true })
        try {
            const result = await postPublic('/product/public/mall/category', {
                keyword: this.data.keyword,
                page: 1,
                pageSize: 20,
            })
            this.setData({
                items: result.items || [],
                message: result.empty ? `无匹配商品（${result.emptyReason || 'NO_MATCHED_PRODUCTS'}）` : '',
                isLoading: false,
            })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    async handleCategory(event) {
        this.setData({ isLoading: true })
        try {
            const result = await postPublic('/product/public/mall/category', {
                categoryId: Number(event.currentTarget.dataset.categoryId),
                page: 1,
                pageSize: 20,
            })
            this.setData({
                items: result.items || [],
                message: result.empty ? `该分类暂无商品（${result.emptyReason || 'NO_MATCHED_PRODUCTS'}）` : '',
                isLoading: false,
            })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    handleDetail(event) {
        wx.navigateTo({ url: `/pages/mall/detail/detail?spuId=${event.currentTarget.dataset.spuId}` })
    },
    handleTerminal() {
        wx.navigateTo({ url: '/pages/print/print' })
    },
    handleOffline() {
        wx.navigateTo({ url: '/pages/offline/offline' })
    },
})
