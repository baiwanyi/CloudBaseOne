/**
 * 场景码与登录态管理：单一 Promise 缓存微信登录码、绑定场景并维护一次性 scene_token 内存态。
 * 复用约定：经 postPublic 调用 /scene/public/code/resolve，由服务端从 openid 推导 customer 与 tenant_id。
 * 关键约束：不传 tenant_id / customerId；scene_token 不入持久存储；切换场景码须清空购物车与顾客编号。
 */
import { postPublic } from './request'
import { invalidateNamespace } from './precache'
import { setStoreValue } from '../behaviors/store'

let loginPromise = null
let sceneToken = null

function getAppSafe() {
    return typeof getApp === 'function' ? getApp() : null
}

export function getWxLoginCode(force = false) {
    if (loginPromise && !force) return loginPromise
    loginPromise = new Promise((resolve, reject) => {
        wx.login({
            success(res) {
                if (res.code) resolve(res.code)
                else reject(new Error('微信登录失败'))
            },
            fail(error) {
                loginPromise = null
                reject(new Error(error.errMsg || '微信登录失败'))
            },
        })
    })
    return loginPromise
}

export async function ensureLoginSession() {
    const valid = await new Promise((resolve) => {
        wx.checkSession({
            success: () => resolve(true),
            fail: () => resolve(false),
        })
    })
    if (!valid) await getWxLoginCode(true)
    return getWxLoginCode()
}

export function getSceneToken() {
    return sceneToken
}

export function setSceneToken(token) {
    sceneToken = token || null
}

export function clearSceneState() {
    const app = getAppSafe()
    const previous = app?.globalData?.sceneCode || ''
    sceneToken = null
    wx.removeStorageSync('accessToken')
    wx.removeStorageSync('mallCart')
    wx.removeStorageSync('mallCustomerId')
    setStoreValue('sceneCode', '')
    setStoreValue('sceneToken', null)
    if (app?.globalData) {
        app.globalData.sceneToken = null
        app.globalData.sceneCode = ''
    }
    if (previous) invalidateNamespace(previous)
}

export async function bindSceneCode(code) {
    const wxLoginCode = await ensureLoginSession()
    const result = await postPublic('/scene/public/code/resolve', { code, wxLoginCode })
    const app = getAppSafe()
    const previous = app?.globalData?.sceneCode || ''
    if (previous && previous !== code) {
        wx.removeStorageSync('mallCart')
        wx.removeStorageSync('mallCustomerId')
        invalidateNamespace(previous)
    }
    sceneToken = result?.sceneToken || null
    setStoreValue('sceneCode', code)
    setStoreValue('sceneToken', sceneToken)
    if (app?.globalData) {
        app.globalData.sceneCode = code
        app.globalData.sceneToken = sceneToken
    }
    return result
}
