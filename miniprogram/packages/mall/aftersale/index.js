/**
 * 售后申请分包页：仅退款/退货退款申请与本人售后进度查询。
 * 复用约定：页面只调用 services/mall/customer，7 天售后期、双人分离审核与账本回退由服务端强制。
 * 关键约束：不传顾客编号，由服务端推导；提交人与后台审批人分离；敏感词命中不回显原文。
 */
import { fetchAfterSaleList, submitAfterSale } from '../../../services/mall/customer'

Page({
    data: {
        orderId: '', type: 'REFUND_ONLY', reason: '', items: [], isLoading: false, message: '',
    },
    onLoad(options) {
        this.setData({ orderId: options.orderId || '' })
        this.loadList()
    },
    async loadList() {
        try {
            const result = await fetchAfterSaleList({ page: 1, pageSize: 50 })
            this.setData({ items: result.items || [] })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    handleTypeChange(event) {
        this.setData({ type: event.detail.value })
    },
    handleReason(event) {
        this.setData({ reason: event.detail.value })
    },
    async handleSubmit() {
        const orderId = Number(this.data.orderId)
        if (!Number.isSafeInteger(orderId) || orderId <= 0) {
            this.setData({ message: '请从订单详情进入售后申请' })
            return
        }
        if (!this.data.reason.trim()) {
            this.setData({ message: '请填写售后原因' })
            return
        }
        this.setData({ isLoading: true, message: '' })
        try {
            await submitAfterSale({ orderId, type: this.data.type, reason: this.data.reason.trim() })
            this.setData({ reason: '', isLoading: false, message: '售后申请已提交' })
            await this.loadList()
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
})
