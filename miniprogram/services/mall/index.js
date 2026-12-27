/**
 * 商城域服务封装：首页、分类、详情、结算试算与下单统一经 services 访问云函数网关。
 * 复用约定：仅调用 utils/request 的 postPublic，入参由调用方按 DTO 组装，金额与库存由服务端重算。
 * 关键约束：不传 tenant_id 与 customerId；顾客身份由服务端从 scene_token 推导。
 */
import { getSceneToken } from '../../utils/scene'
import { postPublic } from '../../utils/request'

function authContext() {
    const sceneToken = getSceneToken()
    return sceneToken ? { sceneToken } : {}
}

export function fetchHome(params = {}) {
    return postPublic('/product/public/mall/home', { ...authContext(), ...params })
}

export function fetchCategory(params = {}) {
    return postPublic('/product/public/mall/category', { ...authContext(), ...params })
}

export function fetchDetail(spuId) {
    return postPublic('/product/public/mall/detail', { ...authContext(), spuId })
}

export function fetchStockState(spuId) {
    return postPublic('/product/public/mall/stock-state', { spuId })
}

export function previewCheckout(payload) {
    return postPublic('/order/public/mall/checkout', { ...authContext(), ...payload })
}

export function createMallOrder(payload) {
    return postPublic('/order/public/mall/order/create', { ...authContext(), ...payload })
}
