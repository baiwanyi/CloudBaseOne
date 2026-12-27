/**
 * 顾客态服务封装：地址、订单、售后、物流与 JSAPI 预支付统一经 services 访问公开端点。
 * 复用约定：每次请求由 utils/scene 获取内存态 scene_token 与微信登录码，服务端推导顾客身份。
 * 关键约束：端侧不传租户或顾客编号；scene_token 过期或失效时提示重新扫码。
 */
import { postPublic } from '../../utils/request'
import { ensureLoginSession, getSceneToken } from '../../utils/scene'

export async function customerAuth() {
    const sceneToken = getSceneToken()
    if (!sceneToken) throw new Error('请先扫描商城场景码')
    const wxLoginCode = await ensureLoginSession()
    return { sceneToken, wxLoginCode }
}

async function customerPost(path, payload = {}) {
    const auth = await customerAuth()
    return postPublic(path, { ...auth, ...payload })
}

export function fetchAddressList() {
    return customerPost('/product/public/mall/address/list')
}

export function upsertAddress(payload) {
    return customerPost('/product/public/mall/address/upsert', payload)
}

export function deleteAddress(id) {
    return customerPost('/product/public/mall/address/delete', { id })
}

export function fetchOrders(params = {}) {
    return customerPost('/order/public/mall/orders', params)
}

export function fetchLogistics(orderNo) {
    return customerPost('/logistics/public/deliveries/get', { orderNo })
}

export function fetchAfterSaleList(params = {}) {
    return customerPost('/order/public/mall/after-sale/list', params)
}

export function submitAfterSale(payload) {
    return customerPost('/order/public/mall/after-sale/submit', payload)
}

export function fetchPrepay(orderNo) {
    return customerPost('/payment/public/mall/prepay', { orderNo })
}

export function fetchPaymentStatus(outTradeNo) {
    return postPublic('/payment/public/status', { outTradeNo })
}
