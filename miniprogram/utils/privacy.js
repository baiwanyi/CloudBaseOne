/**
 * 微信隐私授权同步：主动查询 getPrivacySetting 并响应 onNeedPrivacyAuthorization 自定义弹窗。
 * 复用约定：页面隐私接口前先经 ensurePrivacyAuthorization 检查，同意由 agreePrivacyAuthorization 按钮触发。
 * 关键约束：基础库 <2.32.3 不触发隐私拦截；未同意前不得调用隐私接口，禁止自动替用户同意。
 */
import { setStoreValue } from '../behaviors/store'

let pendingResolve = null

export function installPrivacyListener() {
    if (typeof wx.onNeedPrivacyAuthorization !== 'function') return
    wx.onNeedPrivacyAuthorization((resolve) => {
        pendingResolve = resolve
        setStoreValue('needPrivacy', true)
    })
}

export function getPrivacySetting() {
    if (typeof wx.getPrivacySetting !== 'function') return Promise.resolve({ needAuthorization: false })
    return new Promise((resolve, reject) => {
        wx.getPrivacySetting({ success: resolve, fail: reject })
    })
}

export async function ensurePrivacyAuthorization() {
    const setting = await getPrivacySetting()
    return setting.needAuthorization !== true
}

export function handleAgreePrivacy() {
    if (typeof pendingResolve !== 'function') return
    const resolve = pendingResolve
    pendingResolve = null
    setStoreValue('needPrivacy', false)
    resolve({ buttonId: 'agreePrivacyAuthorization', event: 'agree', reason: '' })
}

export function openPrivacyContract() {
    if (typeof wx.openPrivacyContract === 'function') wx.openPrivacyContract()
}
