/**
 * 会员中心分包页：顾客身份摘要、订单/地址/售后入口、隐私同意记录、数据导出与注销匿名化。
 * 复用约定：顾客信息由服务端从 scene_token 推导，端侧仅展示内存态摘要；合规操作经 services/mall/compliance。
 * 关键约束：导出数据仅含本人白名单字段且不含 openid；注销后清理本地身份与缓存并匿名化地址/快照。
 */
import { getStore } from '../../../behaviors/store'
import { clearSceneState } from '../../../utils/scene'
import { requestSubscribe } from '../../../utils/subscribe'
import { anonymizeCustomer, exportCustomerData, fetchConsents } from '../../../services/mall/compliance'

Page({
    data: {
        sceneCode: '', customerId: '', breakpoint: 'xs',
        consents: [], showAnonymize: false, message: '',
    },
    onShow() {
        const store = getStore()
        this.setData({
            sceneCode: store.sceneCode || wx.getStorageSync('mallSceneCode') || '',
            customerId: wx.getStorageSync('mallCustomerId') || '',
            breakpoint: store.responsive?.breakpoint || 'xs',
        })
        this.loadConsents()
    },
    async loadConsents() {
        try {
            const result = await fetchConsents()
            this.setData({ consents: (result.items || []).map((item) => ({
                ...item,
                label: item.consentType === 'PRIVACY_POLICY' ? '隐私政策'
                    : item.consentType === 'PHONE_NUMBER' ? '手机号'
                        : item.consentType === 'USER_AGREEMENT' ? '用户协议' : '营销通知',
                state: item.revokedAt ? '已撤回' : '已同意',
            })) })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    handleOrders() {
        wx.navigateTo({ url: '/packages/mall/orders/index' })
    },
    handleAddress() {
        wx.navigateTo({ url: '/packages/mall/address/index' })
    },
    handleAfterSale() {
        wx.navigateTo({ url: '/packages/mall/aftersale/index' })
    },
    handlePrivacy() {
        wx.navigateTo({ url: '/packages/mall/terms/index?pageKey=privacy' })
    },
    handleTerms() {
        wx.navigateTo({ url: '/packages/mall/terms/index?pageKey=terms' })
    },
    handleDashboard() {
        wx.navigateTo({ url: '/packages/business/dashboard/index' })
    },
    handleCredit() {
        wx.navigateTo({ url: '/packages/business/credit/index' })
    },
    handleTakeout() {
        wx.navigateTo({ url: '/packages/business/takeout/index' })
    },
    async handleExport() {
        try {
            const data = await exportCustomerData()
            const text = JSON.stringify(data)
            wx.setClipboardData({ data: text })
            this.setData({ message: `已导出本人数据并复制（${text.length} 字符，不含 openid）` })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    async handleSubscribe() {
        try {
            const result = await requestSubscribe()
            this.setData({ message: `订阅结果：同意 ${result.accepted}、拒绝 ${result.rejected}、禁用 ${result.banned}` })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    handleAnonymize() {
        this.setData({ showAnonymize: true })
    },
    handleAnonymizeCancel() {
        this.setData({ showAnonymize: false })
    },
    async handleAnonymizeConfirm() {
        try {
            await anonymizeCustomer()
            clearSceneState()
            wx.removeStorageSync('mallSceneCode')
            wx.removeStorageSync('mallCustomerId')
            this.setData({ showAnonymize: false, sceneCode: '', customerId: '', consents: [], message: '账号已注销并匿名化' })
        } catch (error) {
            this.setData({ showAnonymize: false, message: error.message })
        }
    },
    handleLogout() {
        clearSceneState()
        wx.removeStorageSync('mallSceneCode')
        wx.showToast({ title: '已退出当前场景' })
        this.setData({ sceneCode: '', customerId: '' })
    },
})
