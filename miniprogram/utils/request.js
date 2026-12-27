/**
 * 小程序网关请求层：默认网关构建期注入、灰度网关白名单校验、并发队列、401 单飞刷新与分类超时重试。
 * 复用约定：统一使用 wx.request POST 与 V4 四字段包络，按 !payload.code 解包 result；端点经 services/ 调用。
 * 关键约束：端侧不保存任何内部密钥；重试仅限读与幂等写并采用指数退避加抖动；断网快速失败；同 ID 在途请求可取消。
 */
import { ALLOWED_GATEWAY_HOSTS, GATEWAY_BASE } from '../config'
import { sanitizeText } from './format'
import { reportSummary } from './monitor'

const MAX_CONCURRENCY = 10
const TIMEOUTS = { read: 5000, write: 10000, print: 15000 }
const READ_ACTIONS = new Set([
    'home', 'category', 'detail', 'list', 'get', 'resolve', 'status',
    'prefetch', 'pending', 'profile', 'plans', 'scopes', 'items', 'announcements', 'products',
])
const MAX_RETRIES = 2

let gatewayBase = GATEWAY_BASE.replace(/\/$/, '')
let active = 0
let sequence = 0
let isDisconnected = false
let sessionRefresher = null
let refreshPromise = null
const waitQueue = []
const requestTasks = new Map()

if (typeof wx.onNetworkStatusChange === 'function') {
    wx.onNetworkStatusChange((status) => {
        isDisconnected = !status.isConnected
    })
}

function makeError(message, code, status, requestId) {
    const error = new Error(message)
    error.code = code
    error.status = status
    error.requestId = requestId
    return error
}

function actionOf(path) {
    return String(path).split('/').pop() || ''
}

function classifyTimeout(path) {
    if (path.includes('/print/')) return TIMEOUTS.print
    return READ_ACTIONS.has(actionOf(path)) ? TIMEOUTS.read : TIMEOUTS.write
}

function acquireSlot() {
    return new Promise((resolve) => {
        if (active < MAX_CONCURRENCY) {
            active++
            resolve()
        } else {
            waitQueue.push(resolve)
        }
    })
}

function releaseSlot() {
    active--
    const next = waitQueue.shift()
    if (next) {
        active++
        next()
    }
}

async function withSlot(task) {
    await acquireSlot()
    try {
        return await task()
    } finally {
        releaseSlot()
    }
}

function sendOnce(requestId, path, data, withAuth, token, timeout) {
    const header = { 'content-type': 'application/json' }
    if (withAuth) header.authorization = `Bearer ${token}`
    return new Promise((resolve, reject) => {
        const task = wx.request({
            url: gatewayBase + path,
            method: 'POST',
            header,
            data,
            timeout,
            success(res) {
                const payload = res.data || {}
                if (res.statusCode >= 200 && res.statusCode < 300 && !payload.code) {
                    resolve(payload.result)
                    return
                }
                const code = payload.code || (res.statusCode === 401 ? 'AUTH_EXPIRED' : `HTTP_${res.statusCode}`)
                reject(makeError(payload.message || `请求失败（${res.statusCode}）`, code, res.statusCode, payload.requestId))
            },
            fail(error) {
                reject(makeError(error.errMsg || '网络异常', 'NETWORK_ERROR', 0, requestId))
            },
            complete() {
                requestTasks.delete(requestId)
            },
        })
        requestTasks.set(requestId, task)
    })
}

function refreshOnce() {
    if (typeof sessionRefresher !== 'function') {
        wx.removeStorageSync('accessToken')
        return Promise.reject(makeError('登录态已失效，请重新登录', 'AUTH_EXPIRED', 401))
    }
    if (refreshPromise === null) {
        refreshPromise = Promise.resolve()
            .then(sessionRefresher)
            .finally(() => {
                refreshPromise = null
            })
    }
    return refreshPromise
}

function waitBackoff(attempt) {
    return new Promise((resolve) => {
        setTimeout(resolve, 200 * 2 ** (attempt - 1) + Math.random() * 100)
    })
}

async function send(path, data, withAuth, options = {}) {
    const network = wx.getNetworkType()
    if (isDisconnected || network.networkType === 'none') {
        throw makeError('网络未连接，请稍后重试', 'NETWORK_ERROR', 0)
    }
    const requestId = options.requestId || `mp:${++sequence}`
    const previous = requestTasks.get(requestId)
    if (previous) previous.abort()
    const timeout = classifyTimeout(path)
    const isIdempotent = READ_ACTIONS.has(actionOf(path))
    let token = ''
    if (withAuth) {
        token = wx.getStorageSync('accessToken') || ''
        if (!token) throw makeError('请先完成终端身份登录', 'AUTH_MISSING', 401)
    }
    let lastError = null
    let refreshed = false
    for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
        if (attempt > 0) await waitBackoff(attempt)
        try {
            return await withSlot(() => sendOnce(requestId, path, data, withAuth, token, timeout))
        } catch (error) {
            lastError = error
            if (error.status === 401 && withAuth && !refreshed) {
                refreshed = true
                token = await refreshOnce()
                continue
            }
            if (error.status === 401 || !isIdempotent || error.code === 'AUTH_MISSING') break
        }
    }
    reportSummary('request_failed', { requestId, pagePath: sanitizeText(path, 60) })
    throw lastError
}

export function post(path, data = {}, options = {}) {
    return send(path, data, true, options)
}

export function postPublic(path, data = {}, options = {}) {
    return send(path, data, false, options)
}

export function getGatewayBase() {
    return gatewayBase
}

export function setRuntimeGateway(candidate) {
    const match = /^https:\/\/([A-Za-z0-9.-]+)(?::\d+)?(?:\/|$)/.exec(String(candidate || ''))
    if (!match || !ALLOWED_GATEWAY_HOSTS.includes(match[1])) return false
    gatewayBase = String(candidate).replace(/\/$/, '')
    return true
}

export function registerSessionRefresher(refresher) {
    sessionRefresher = refresher
}

export function abortRequest(requestId) {
    const task = requestTasks.get(requestId)
    if (task) {
        task.abort()
        requestTasks.delete(requestId)
    }
}

/** 服务端按版本号下发灰度网关，仅接受预置白名单域名后覆盖内存态 */
export async function applyGatewayRoute(version) {
    try {
        const result = await postPublic('/service/public/gateway/route', { version })
        if (result && typeof result.gatewayBase === 'string' && result.gatewayBase.length > 0) {
            return setRuntimeGateway(result.gatewayBase)
        }
    } catch (error) {
        reportSummary('gateway_route_failed', { requestId: error?.requestId || '' })
    }
    return false
}
