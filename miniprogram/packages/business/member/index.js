/**
 * 会员中心分包页：顾客身份摘要、订单/地址/售后入口与登录态清理。
 * 复用约定：顾客信息由服务端从 scene_token 推导，端侧仅展示内存态摘要。
 * 关键约束：会员资产与积分端点待 A5 店员态/顾客态授权落地后接入；退出登录清理令牌与预缓存命名空间。
 */
import { getStore } from '../../../behaviors/store'
import { clearSceneState } from '../../../utils/scene'

Page({
    data: { sceneCode: '', customerId: '', breakpoint: 'xs' },
    onShow() {
        const store = getStore()
        this.setData({
            sceneCode: store.sceneCode || wx.getStorageSync('mallSceneCode') || '',
            customerId: wx.getStorageSync('mallCustomerId') || '',
            breakpoint: store.responsive?.breakpoint || 'xs',
        })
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
    handleLogout() {
        clearSceneState()
        wx.removeStorageSync('mallSceneCode')
        wx.showToast({ title: '已退出当前场景' })
        this.setData({ sceneCode: '', customerId: '' })
    },
})
