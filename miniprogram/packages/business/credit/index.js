/**
 * 租户积分简版视图分包页：展示可用/冻结/即将过期余额、活动与最近 20 笔流水。
 * 复用约定：页面只调用 services/business；余额以服务端流水汇总为准。
 * 关键约束：不足策略（STRICT/DEGRADED/GRACE）与预警由服务端配置下发，端侧不自行扣减。
 */
import { fetchMiniCredit } from '../../../services/business'

function extractItems(value) {
    return Array.isArray(value) ? value : Array.isArray(value?.items) ? value.items : []
}

Page({
    data: { balance: {}, campaigns: [], ledger: [], isLoading: false, message: '' },
    onShow() {
        this.load()
    },
    async load() {
        this.setData({ isLoading: true, message: '' })
        try {
            const result = await fetchMiniCredit()
            this.setData({
                balance: result.balance || {},
                campaigns: extractItems(result.campaigns),
                ledger: extractItems(result.ledger).slice(0, 20),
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
