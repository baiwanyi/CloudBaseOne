/**
 * 订阅消息授权同步：在用户点击交互中调起 wx.requestSubscribeMessage 并回传三态。
 * 复用约定：模板 ID 由 services/notify 从服务端下发，授权结果经 recordSubscribeConsent 留痕。
 * 关键约束：accept 允许发送、reject 记 SKIPPED 不算失败、ban 记 BANNED 且本地不再提示、不重试。
 */
import { fetchSubscribeTemplates, recordSubscribeConsent } from '../services/notify'

const BANNED_KEY = 'subscribeBannedTemplates'

function getBanned() {
    return wx.getStorageSync(BANNED_KEY) || []
}

export async function requestSubscribe() {
    const banned = getBanned()
    const result = await fetchSubscribeTemplates()
    const templates = (result.items || []).filter((item) => item.providerTemplateId && !banned.includes(item.providerTemplateId))
    if (templates.length === 0) return { accepted: 0, rejected: 0, banned: 0, message: '暂无可订阅模板' }

    const tmplIds = templates.map((item) => item.providerTemplateId)
    const res = await wx.requestSubscribeMessage({ tmplIds })
    let accepted = 0
    let rejected = 0
    let bannedCount = 0
    const nextBanned = [...banned]

    for (const template of templates) {
        const state = res[template.providerTemplateId]
        if (state !== 'accept' && state !== 'reject' && state !== 'ban') continue
        if (state === 'ban' && !nextBanned.includes(template.providerTemplateId)) {
            nextBanned.push(template.providerTemplateId)
        }
        if (state === 'accept') accepted += 1
        if (state === 'reject') rejected += 1
        if (state === 'ban') bannedCount += 1
        try {
            await recordSubscribeConsent(template.templateKey, state)
        } catch (_error) {
            wx.reportMonitor?.('subscribe_consent_failed', 1)
        }
    }
    if (nextBanned.length !== banned.length) wx.setStorageSync(BANNED_KEY, nextBanned)
    return { accepted, rejected, banned: bannedCount }
}
