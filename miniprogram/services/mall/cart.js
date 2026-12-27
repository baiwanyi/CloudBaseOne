/**
 * 本地单门店购物车服务：仅持久化 skuId/quantity 与展示字段，绑定 sceneCode/storeId。
 * 复用约定：与 behaviors/store 的 sceneCode 同步；金额、优惠与库存一律由服务端试算。
 * 关键约束：切换场景码由 utils/scene 清空购物车；数量上限 999，售罄 SKU 不可加入。
 */
import { getStore } from '../../behaviors/store'

export function getCart() {
    return wx.getStorageSync('mallCart') || []
}

export function addCartLine(sku, quantity, item) {
    if (sku.stockState === 'SOLD_OUT' || sku.stock <= 0) throw new Error('该商品已售罄')
    const store = getStore()
    const cart = getCart()
    const existing = cart.find((line) => line.skuId === sku.id)
    if (existing) {
        existing.quantity = Math.min(999, existing.quantity + quantity)
    } else {
        cart.push({
            skuId: sku.id,
            quantity: Math.min(999, quantity),
            spuId: item.id,
            title: item.title,
            specName: sku.specName,
            specValue: sku.specValue,
            priceCents: sku.priceCents,
            sceneCode: store.sceneCode || wx.getStorageSync('mallSceneCode') || '',
            storeId: store.scene?.storeId ?? null,
        })
    }
    wx.setStorageSync('mallCart', cart)
    return cart
}

export function updateCartQuantity(skuId, quantity) {
    const cart = getCart().map((line) =>
        line.skuId === skuId ? { ...line, quantity: Math.max(1, Math.min(999, Math.floor(quantity))) } : line,
    )
    wx.setStorageSync('mallCart', cart)
    return cart
}

export function removeCartLine(skuId) {
    const cart = getCart().filter((line) => line.skuId !== skuId)
    wx.setStorageSync('mallCart', cart)
    return cart
}

export function clearCart() {
    wx.removeStorageSync('mallCart')
    return []
}
