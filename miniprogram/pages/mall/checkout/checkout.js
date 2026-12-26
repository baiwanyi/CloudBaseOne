/**
 * 商城结算与下单：公开端点试算应付并由服务端重算，提交后清空本地购物车。
 * 复用约定：经 postPublic 访问 /order/public/mall/checkout 与 /order/public/mall/order/create。
 * 关键约束：订单号由端侧生成并作为服务端幂等键；金额与库存一律以服务端重算为准。
 */
import { postPublic } from '../../../utils/request'

function buildOrderNo() {
    const suffix = String(Math.floor(Math.random() * 10000)).padStart(4, '0')
    return `MALL${Date.now()}${suffix}`
}

Page({
    data: {
        sceneCode: '', customerId: '', receiver: '', phone: '', region: '', detail: '', remark: '',
        items: [], preview: null, orderNo: '', message: '', isLoading: false,
    },
    onLoad() {
        this.setData({
            sceneCode: wx.getStorageSync('mallSceneCode') || '',
            customerId: wx.getStorageSync('mallCustomerId') || '',
            items: wx.getStorageSync('mallCart') || [],
        })
    },
    handleInput(event) {
        const field = event.currentTarget.dataset.field
        this.setData({ [field]: event.detail.value })
    },
    buildPayload() {
        const data = this.data
        if (!data.sceneCode) throw new Error('请先扫描商城场景码')
        const customerId = Number(data.customerId)
        if (!Number.isSafeInteger(customerId) || customerId <= 0) throw new Error('请填写顾客编号')
        if (!Array.isArray(data.items) || data.items.length === 0) throw new Error('购物车为空')
        return {
            sceneCode: data.sceneCode,
            customerId,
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
            const preview = await postPublic('/order/public/mall/checkout', this.buildPayload())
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
            await postPublic('/order/public/mall/order/create', {
                ...payload,
                orderNo,
                ...(this.data.remark ? { remark: this.data.remark } : {}),
            })
            wx.setStorageSync('mallCustomerId', String(payload.customerId))
            wx.removeStorageSync('mallCart')
            this.setData({ orderNo, items: [], preview: null, isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
})
