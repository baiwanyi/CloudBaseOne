/**
 * 小程序端侧可观测采集：统一收集页面异常、未处理拒绝与性能摘要并输出 info 级单行 JSON。
 * 复用约定：复用 format.js 的 sanitizeText 做控制字符清洗，摘要经 requestId / scene_code 关联端云链路。
 * 关键约束：单条 ≤512 字符，禁止上报 openid / 手机号 / 令牌 / 签名 URL；异常摘要以 info 级输出以匹配日志采集。
 */
import { sanitizeText } from './format'

const MAX_LINE = 512

function summary(event, detail = {}) {
    const safe = {}
    for (const key of ['requestId', 'scene_code', 'keyHash', 'layer', 'size', 'ageMs', 'libVersion', 'pagePath']) {
        if (detail[key] !== undefined) safe[key] = sanitizeText(detail[key], 64)
    }
    const line = JSON.stringify({ level: 'info', event, ...safe })
    console.info(line.length <= MAX_LINE ? line : `${line.slice(0, MAX_LINE - 3)}...`)
}

export function reportSummary(event, detail) {
    summary(event, detail)
}

export function installMonitor() {
    const libVersion = wx.getSystemInfoSync().SDKVersion || 'unknown'
    const base = { libVersion }

    wx.onError((error) => {
        summary('app_error', { ...base, pagePath: sanitizeText(error?.stack || '', 80) })
    })
    wx.onUnhandledRejection((event) => {
        summary('unhandled_rejection', { ...base, pagePath: sanitizeText(event?.reason?.message || '', 80) })
    })
    wx.onPageNotFound((event) => {
        summary('page_not_found', { ...base, pagePath: sanitizeText(event?.path || '', 80) })
    })
}
