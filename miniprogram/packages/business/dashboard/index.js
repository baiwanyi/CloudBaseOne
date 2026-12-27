/**
 * 经营情况看板分包页：窄屏卡片式展示日成交趋势、预估区间与分析告警。
 * 复用约定：页面只调用 services/business；所有统计与预估由服务端重算。
 * 关键约束：历史不足 7 天时服务端返回 INSUFFICIENT_DATA，端侧如实提示不自行估算。
 */
import { fetchMiniDashboard } from '../../../services/business'

function extractItems(value) {
    return Array.isArray(value) ? value : Array.isArray(value?.items) ? value.items : []
}

Page({
    data: { daily: [], forecasts: [], alerts: [], isLoading: false, message: '' },
    onShow() {
        this.load()
    },
    async load() {
        this.setData({ isLoading: true, message: '' })
        try {
            const result = await fetchMiniDashboard()
            const daily = extractItems(result.dailyStats).slice(-7).map((item) => ({
                ...item,
                date: item.statDate || item.date || '',
                amountCents: item.paidAmountCents ?? item.totalAmountCents ?? item.amountCents ?? 0,
            }))
            const max = Math.max(1, ...daily.map((item) => item.amountCents))
            this.setData({
                daily: daily.map((item) => ({ ...item, ratio: Math.round((item.amountCents / max) * 100) })),
                forecasts: extractItems(result.forecasts),
                alerts: extractItems(result.alerts),
                isLoading: false,
            })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    handleRefresh() {
        this.load()
    },
})
