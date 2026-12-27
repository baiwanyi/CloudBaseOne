/**
 * 外卖日终对账只读分包页：展示导入金额、实付金额与差异。
 * 复用约定：页面只调用 services/business；对账差异由服务端 takeout_reconcile 计算。
 * 关键约束：只读不修改外卖订单；差异仅展示，不自动抹平。
 */
import { fetchTakeoutReconcile } from '../../../services/business'

Page({
    data: { date: '', items: [], isLoading: false, message: '' },
    onLoad(options) {
        this.setData({ date: options.date || '' })
        this.load()
    },
    async load() {
        this.setData({ isLoading: true, message: '' })
        try {
            const result = await fetchTakeoutReconcile(this.data.date || undefined)
            const items = Array.isArray(result.items) ? result.items : result ? [result] : []
            this.setData({ items, isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    handleRefresh() {
        this.load()
    },
})
