/**
 * 商城商品详情：读取公开商品白名单详情并选择 SKU 加入本地购物车。
 * 复用约定：经 postPublic 访问 /product/public/mall/detail，价格与库存以服务端为准。
 * 关键约束：购物车仅缓存 skuId 与数量，结算时由服务端重算金额与库存。
 */
import { postPublic } from '../../../utils/request'

Page({
    data: { item: null, skuIndex: 0, quantity: 1, message: '' },
    onLoad(options) {
        this.spuId = Number(options.spuId)
        this.loadDetail()
    },
    async loadDetail() {
        try {
            const result = await postPublic('/product/public/mall/detail', { spuId: this.spuId })
            this.setData({
                item: result.item,
                message: result.empty ? `商品不可用（${result.emptyReason || 'PRODUCT_NOT_AVAILABLE'}）` : '',
            })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    handleSku(event) {
        this.setData({ skuIndex: Number(event.currentTarget.dataset.index) })
    },
    handleQuantity(event) {
        const parsed = Number(event.detail.value)
        this.setData({ quantity: Number.isFinite(parsed) ? Math.max(1, Math.min(999, Math.floor(parsed))) : 1 })
    },
    handleAddCart() {
        const item = this.data.item
        const skus = item && Array.isArray(item.skus) ? item.skus : []
        const sku = skus[this.data.skuIndex]
        if (!sku) {
            this.setData({ message: '该商品无可购买 SKU' })
            return
        }
        const cart = wx.getStorageSync('mallCart') || []
        const existing = cart.find((line) => line.skuId === sku.id)
        if (existing) {
            existing.quantity = Math.min(999, existing.quantity + this.data.quantity)
        } else {
            cart.push({
                skuId: sku.id,
                quantity: this.data.quantity,
                spuId: item.id,
                title: item.title,
                specName: sku.specName,
                specValue: sku.specValue,
                priceCents: sku.priceCents,
            })
        }
        wx.setStorageSync('mallCart', cart)
        wx.showToast({ title: '已加入购物车' })
    },
    handleCheckout() {
        wx.navigateTo({ url: '/pages/mall/checkout/checkout' })
    },
})
