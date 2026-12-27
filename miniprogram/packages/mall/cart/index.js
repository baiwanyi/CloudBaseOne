/**
 * 购物车分包页：单门店本地购物车行管理与结算入口。
 * 复用约定：仅调用 services/mall/cart，金额与库存以服务端结算试算为准。
 * 关键约束：售罄商品置灰，数量上限 999，切换场景码时购物车已由 utils/scene 清空。
 */
import {
    clearCart, getCart, removeCartLine, updateCartQuantity,
} from '../../../services/mall/cart'

Page({
    data: { items: [], totalCents: 0, showClear: false },
    onShow() {
        this.refresh()
    },
    refresh() {
        const items = getCart()
        const totalCents = items.reduce((sum, line) => sum + (line.priceCents || 0) * line.quantity, 0)
        this.setData({ items, totalCents })
    },
    handleQuantity(event) {
        const skuId = Number(event.currentTarget.dataset.skuId)
        const quantity = Number(event.detail.value)
        if (!Number.isFinite(quantity)) return
        updateCartQuantity(skuId, quantity)
        this.refresh()
    },
    handleRemove(event) {
        removeCartLine(Number(event.currentTarget.dataset.skuId))
        this.refresh()
    },
    handleClearConfirm() {
        clearCart()
        this.setData({ showClear: false })
        this.refresh()
    },
    handleClear() {
        this.setData({ showClear: true })
    },
    handleClearCancel() {
        this.setData({ showClear: false })
    },
    handleCheckout() {
        if (this.data.items.length === 0) return
        wx.navigateTo({ url: '/pages/mall/checkout/checkout' })
    },
})
