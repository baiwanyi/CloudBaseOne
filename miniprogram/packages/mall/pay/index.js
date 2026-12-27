/**
 * 支付结果分包页：调起微信 JSAPI 支付并轮询支付状态，展示结果与订单入口。
 * 复用约定：预支付参数经 services/mall/customer 获取，密钥仅存服务端；轮询使用 /payment/public/status。
 * 关键约束：支付凭据未就绪返回明确提示，不模拟成功；onHide 停止轮询与支付态。
 */
import { fetchPaymentStatus, fetchPrepay } from '../../../services/mall/customer'

const MAX_POLL = 30
const POLL_INTERVAL = 2000

Page({
    data: { orderNo: '', outTradeNo: '', amountCents: 0, state: 'loading', message: '' },
    onLoad(options) {
        this.setData({ orderNo: options.orderNo || '' })
        this.startPay()
    },
    onShow() {
        this._stopped = false
        if (this.data.state === 'loading' && this.data.outTradeNo) this.pollStatus(0)
    },
    onHide() {
        this.stopPolling()
    },
    onUnload() {
        this.stopPolling()
    },
    stopPolling() {
        if (this._pollTimer) clearTimeout(this._pollTimer)
        this._pollTimer = null
        this._stopped = true
    },
    async startPay() {
        this.setData({ state: 'loading', message: '' })
        try {
            const prepay = await fetchPrepay(this.data.orderNo)
            this.setData({ outTradeNo: prepay.outTradeNo || '', amountCents: prepay.amountCents || 0 })
            if (!prepay.payParams) {
                this.setData({ state: 'error', message: '支付通道暂不可用或订单已发起支付' })
                return
            }
            await wx.requestPayment(prepay.payParams)
            this.pollStatus(0)
        } catch (error) {
            this.setData({ state: 'error', message: error.message || '支付失败' })
        }
    },
    async pollStatus(attempt) {
        if (this._stopped) return
        try {
            const status = await fetchPaymentStatus(this.data.outTradeNo)
            const state = status?.status || status?.item?.status
            if (state === 'PAID' || state === 'SUCCESS') {
                this.setData({ state: 'success', message: '支付成功' })
                return
            }
            if (state === 'CLOSED' || state === 'FAILED') {
                this.setData({ state: 'error', message: '支付已关闭或失败' })
                return
            }
        } catch (error) {
            if (attempt >= MAX_POLL - 1) {
                this.setData({ state: 'error', message: `状态查询失败：${error.message}` })
                return
            }
        }
        if (attempt + 1 >= MAX_POLL) {
            this.setData({ state: 'error', message: '支付状态查询超时，请稍后在订单列表查看' })
            return
        }
        this._pollTimer = setTimeout(() => {
            this.pollStatus(attempt + 1)
        }, POLL_INTERVAL)
    },
    handleOrders() {
        wx.redirectTo({ url: '/packages/mall/orders/index' })
    },
})
