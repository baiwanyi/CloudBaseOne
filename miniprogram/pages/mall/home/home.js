/**
 * 商城首页：绑定 MALL 场景码、启动预拉取、Banner/公告与公开商品白名单展示。
 * 复用约定：页面只调用 services/ 与 behaviors/，静态配置经预缓存读取，商品与库存实时取。
 * 关键约束：不传 tenant_id；scene_token 由服务端签发且仅存内存；首屏 onReady 后空闲分批预缓存。
 */
import { getStore, setStoreValue, storeBehavior } from '../../../behaviors/store'
import { reportSummary } from '../../../utils/monitor'
import { handleAgreePrivacy, openPrivacyContract } from '../../../utils/privacy'
import { handleResponsiveResize } from '../../../utils/responsive'
import { bindSceneCode, getSceneToken } from '../../../utils/scene'
import { fetchAnnouncements, fetchMiniProgramItems } from '../../../services/content'
import { claimDailyLogin } from '../../../services/mall/discovery'
import { fetchCategory, fetchHome } from '../../../services/mall'
import { loadAnnouncements, loadHomeItems, warmupStatic } from '../../../services/precache'
import { fetchPrefetch, recordSceneVisit } from '../../../services/scene'

function getVisitorKey() {
    let key = wx.getStorageSync('mpVisitorKey')
    if (!key) {
        key = `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`
        wx.setStorageSync('mpVisitorKey', key)
    }
    return key
}

function logCacheFailure(name, error) {
    reportSummary('cache_load_failed', { keyHash: name, requestId: error?.requestId || '' })
}

Page({
    behaviors: [storeBehavior],
    data: {
        sceneCode: '', categories: [], items: [], banners: [], notices: [], keyword: '',
        message: '', isLoading: false, isEmpty: false, showPrivacy: false, breakpoint: 'xs',
    },
    onLoad(options) {
        const code = options.code || options.scene || ''
        if (code) {
            this.bindScene(code)
            return
        }
        this.setData({ sceneCode: wx.getStorageSync('mallSceneCode') || '' })
        this.loadHome()
        this.claimDailyLogin()
    },
    onShow() {
        const state = getStore()
        this.setData({
            breakpoint: state.responsive?.breakpoint || 'xs',
            showPrivacy: state.needPrivacy === true,
        })
    },
    onReady() {
        setTimeout(() => {
            warmupStatic().catch((error) => logCacheFailure('warmupStatic', error))
        }, 1500)
    },
    onHide() {
        if (this._responsiveTimer) clearTimeout(this._responsiveTimer)
    },
    onResize(event) {
        handleResponsiveResize(this, event, (state) => this.setData({ breakpoint: state.breakpoint }))
    },
    onStoreChange(key, value) {
        if (key === 'responsive') this.setData({ breakpoint: value.breakpoint })
        if (key === 'needPrivacy') this.setData({ showPrivacy: value })
    },
    async bindScene(code) {
        this.setData({ isLoading: true })
        try {
            await getApp().globalData.loginReady
            const result = await bindSceneCode(code)
            if (result.item.codeType !== 'MALL') {
                this.setData({ message: '该场景码不是商城码', isLoading: false })
                return
            }
            wx.setStorageSync('mallSceneCode', result.item.code)
            setStoreValue('sceneCode', result.item.code)
            recordSceneVisit(result.item.code, getVisitorKey()).catch((error) => {
                reportSummary('scene_visit_failed', { requestId: error?.requestId || '' })
            })
            fetchPrefetch().then((bundle) => this.applyPrefetch(bundle)).catch((error) => {
                reportSummary('prefetch_failed', { requestId: error?.requestId || '' })
            })
            this.setData({ sceneCode: result.item.code })
            await this.loadHome()
            this.claimDailyLogin()
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    async claimDailyLogin() {
        if (!getSceneToken()) return
        try {
            const result = await claimDailyLogin()
            if (result && !result.isIdempotent) {
                wx.showToast({ title: `今日已领 +${result.amount} 积分` })
            }
        } catch (error) {
            reportSummary('daily_login_claim_failed', { requestId: error?.requestId || '' })
        }
    },
    applyPrefetch(bundle) {
        if (!bundle) return
        this.setData({
            banners: bundle.banners || [],
            notices: bundle.notifications || [],
            categories: bundle.categories || this.data.categories,
        })
    },
    async loadHome() {
        this.setData({ isLoading: true, message: '' })
        try {
            const result = await fetchHome({ sceneCode: this.data.sceneCode })
            const [homeItems, announcements] = await Promise.all([
                loadHomeItems().catch((error) => {
                    logCacheFailure('homeItems', error)
                    return fetchMiniProgramItems().catch((liveError) => {
                        logCacheFailure('homeItemsLive', liveError)
                        return null
                    })
                }),
                loadAnnouncements().catch((error) => {
                    logCacheFailure('announcements', error)
                    return fetchAnnouncements().catch((liveError) => {
                        logCacheFailure('announcementsLive', liveError)
                        return null
                    })
                }),
            ])
            const banners = homeItems?.banners || homeItems?.items || []
            this.setData({
                categories: result.categories || this.data.categories,
                items: result.items || [],
                banners: Array.isArray(banners) ? banners.slice(0, 5) : [],
                notices: announcements?.items || [],
                isEmpty: result.empty === true || (result.items || []).length === 0,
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
        await this.queryCategory({ keyword: this.data.keyword })
    },
    async handleCategory(event) {
        await this.queryCategory({ categoryId: Number(event.currentTarget.dataset.categoryId) })
    },
    async queryCategory(params) {
        this.setData({ isLoading: true, message: '' })
        try {
            const result = await fetchCategory({ ...params, page: 1, pageSize: 20 })
            this.setData({
                items: result.items || [],
                isEmpty: (result.items || []).length === 0,
                message: result.empty ? `无匹配商品（${result.emptyReason || 'NO_MATCHED_PRODUCTS'}）` : '',
                isLoading: false,
            })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    handleDetail(event) {
        wx.navigateTo({ url: `/pages/mall/detail/detail?spuId=${event.currentTarget.dataset.spuId}` })
    },
    handleCategoryPage() {
        wx.navigateTo({ url: `/packages/mall/category/index?sceneCode=${this.data.sceneCode}` })
    },
    handleTerminal() {
        wx.navigateTo({ url: '/pages/print/print' })
    },
    handleOffline() {
        wx.navigateTo({ url: '/pages/offline/offline' })
    },
    handleAgreePrivacy,
    openPrivacyContract,
    onShareAppMessage() {
        return { title: '微边商城', path: `/pages/mall/home/home?scene=${this.data.sceneCode}` }
    },
    onShareTimeline() {
        return { title: '微边商城', query: `scene=${this.data.sceneCode}` }
    },
})
