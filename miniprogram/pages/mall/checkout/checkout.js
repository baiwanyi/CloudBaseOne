/**
 * 商城结算与下单：公开端点试算应付并由服务端重算，提交后清空本地购物车。
 * 复用约定：页面只调用 services/mall；订单号作为服务端幂等键，金额与库存一律以服务端重算为准。
 * 关键约束：手机号输入前须完成微信隐私授权同步；携带 scene_token，顾客编号仅作 A3 落地前的联调过渡。
 */
import { getStore, storeBehavior } from '../../../behaviors/store'
import { ensurePrivacyAuthorization, handleAgreePrivacy, openPrivacyContract } from '../../../utils/privacy'
import { handleResponsiveResize } from '../../../utils/responsive'
import { getSceneToken } from '../../../utils/scene'
import { createMallOrder, previewCheckout } from '../../../services/mall'

let orderSeq = 0

function buildOrderNo() {
    orderSeq += 1
    return `MALL${Date.now()}${String(orderSeq).padStart(4, '0')}${Math.random().toString(36).slice(2, 6)}`
}

Page({
    behaviors: [storeBehavior],
    data: {
        sceneCode: '', customerId: '', receiver: '', phone: '', region: '', detail: '', remark: '',
        items: [], preview: null, orderNo: '', message: '', isLoading: false,
        showPrivacy: false, showSuccess: false, breakpoint: 'xs',
    },
    onLoad() {
        this.setData({
            sceneCode: wx.getStorageSync('mallSceneCode') || '',
            customerId: wx.getStorageSync('mallCustomerId') || '',
            items: wx.getStorageSync('mallCart') || [],
        })
    },
    onShow() {
        const state = getStore()
        this.setData({
            breakpoint: state.responsive?.breakpoint || 'xs',
            showPrivacy: state.needPrivacy === true,
        })
    },
    onResize(event) {
        handleResponsiveResize(this, event, (state) => this.setData({ breakpoint: state.breakpoint }))
    },
    onStoreChange(key, value) {
        if (key === 'responsive') this.setData({ breakpoint: value.breakpoint })
        if (key === 'needPrivacy') this.setData({ showPrivacy: value })
    },
    async handleInput(event) {
        const field = event.currentTarget.dataset.field
        if (field === 'phone' && !(await ensurePrivacyAuthorization())) {
            this.setData({ showPrivacy: true })
            return
        }
        this.setData({ [field]: event.detail.value })
    },
    buildPayload() {
        const data = this.data
        if (!data.sceneCode) throw new Error('请先扫描商城场景码')
        const customerId = Number(data.customerId)
        if (!Number.isSafeInteger(customerId) || customerId <= 0) throw new Error('请填写顾客编号')
        if (!Array.isArray(data.items) || data.items.length === 0) throw new Error('购物车为空')
        const sceneToken = getSceneToken()
        return {
            sceneCode: data.sceneCode,
            customerId,
            ...(sceneToken ? { sceneToken } : {}),
            address: {
                receiver: data.receiver,
                phone: data.phone,
                region: data.region,
                detail: data.detail,
            },
            items: data.items.map((line) => ({ skuId: line.skuId, quantity: line.quantity })),
        }
    },
    async handlePreview() {
        this.setData({ isLoading: true, message: '' })
        try {
            const preview = await previewCheckout(this.buildPayload())
            this.setData({ preview, isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    async handleSubmit() {
        this.setData({ isLoading: true, message: '' })
        try {
            const payload = this.buildPayload()
            const orderNo = buildOrderNo()
            await createMallOrder({
                ...payload,
                orderNo,
                ...(this.data.remark ? { remark: this.data.remark } : {}),
            })
            wx.setStorageSync('mallCustomerId', String(payload.customerId))
            wx.removeStorageSync('mallCart')
            this.setData({ orderNo, items: [], preview: null, isLoading: false, showSuccess: true })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    handleAgreePrivacy,
    openPrivacyContract,
})
