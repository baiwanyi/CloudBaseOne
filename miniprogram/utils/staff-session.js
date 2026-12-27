/**
 * 小程序店员态会话：调用公开登录端点换取服务端签发的短期终端令牌并注入请求层。
 * 复用约定：与 utils/request 的 401 单飞刷新联动，令牌仅存本地 accessToken，端侧不持密钥。
 * 关键约束：未绑定店员返回 403；退出登录或 401 不可恢复时立即清理令牌与内存态。
 */
import { setStoreValue } from '../behaviors/store'
import { postPublic, registerSessionRefresher } from './request'
import { ensureLoginSession } from './scene'

export async function staffLogin() {
    const wxLoginCode = await ensureLoginSession()
    const result = await postPublic('/auth/public/mini-program/staff-login', { wxLoginCode })
    wx.setStorageSync('accessToken', result.accessToken)
    setStoreValue('staffUser', result.user)
    setStoreValue('isStaffLoggedIn', true)
    return result
}

export function staffLogout() {
    wx.removeStorageSync('accessToken')
    setStoreValue('staffUser', null)
    setStoreValue('isStaffLoggedIn', false)
}

export function isStaffLoggedIn() {
    return Boolean(wx.getStorageSync('accessToken'))
}

export function registerStaffSessionRefresh() {
    registerSessionRefresher(staffLogin)
}
