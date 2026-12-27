/**
 * 顾客发现服务封装：每日登录积分、收藏切换/列表与浏览历史记录/列表。
 * 复用约定：复用 services/mall/customer 的 customerAuth，身份由服务端从 scene_token 推导。
 * 关键约束：DAILY_LOGIN 活动码由服务端固定，失败不阻断登录；收藏与浏览历史按顾客归属隔离。
 */
import { postPublic } from '../../utils/request'
import { customerAuth } from './customer'

async function discoveryPost(path, payload = {}) {
    const auth = await customerAuth()
    return postPublic(path, { ...auth, ...payload })
}

export function claimDailyLogin() {
    return discoveryPost('/product/public/mall/daily-login/claim')
}

export function toggleFavorite(refType, refId) {
    return discoveryPost('/product/public/mall/favorite/toggle', { refType, refId })
}

export function fetchFavorites(params = {}) {
    return discoveryPost('/product/public/mall/favorite/list', params)
}

export function addViewHistory(refType, refId) {
    return discoveryPost('/product/public/mall/view-history/add', { refType, refId })
}

export function fetchViewHistory(limit = 20) {
    return discoveryPost('/product/public/mall/view-history/list', { limit })
}
