/**
 * 小程序业务请求：携带宿主会话 Bearer 令牌访问云函数网关。
 * 复用约定：统一使用 wx.request 原生能力与 V4 四字段包络，超时 5 秒。
 * 关键约束：端侧不保存任何内部密钥；无令牌时直接提示登录，不发起匿名请求。
 */

const GATEWAY_BASE = 'https://cloudbaseone-d1goqvyky371438e7.service.tcloudbase.com'

function send(path, data, withAuth) {
    const header = { 'content-type': 'application/json' }
    if (withAuth) {
        const token = wx.getStorageSync('accessToken')
        if (!token) {
            return Promise.reject(new Error('请先完成终端身份登录'))
        }
        header.authorization = `Bearer ${token}`
    }
    return new Promise((resolve, reject) => {
        wx.request({
            url: GATEWAY_BASE + path,
            method: 'POST',
            header,
            data,
            timeout: 5000,
            success(res) {
                const payload = res.data || {}
                if (res.statusCode >= 200 && res.statusCode < 300 && !payload.code) {
                    resolve(payload.result)
                    return
                }
                reject(new Error(payload.message || `请求失败（${res.statusCode}）`))
            },
            fail(error) {
                reject(new Error(error.errMsg || '网络异常'))
            },
        })
    })
}

export function post(path, data = {}) {
    return send(path, data, true)
}

/** 公开商城端点请求：免会话令牌，仍使用 V4 四字段包络与 5 秒超时 */
export function postPublic(path, data = {}) {
    return send(path, data, false)
}
