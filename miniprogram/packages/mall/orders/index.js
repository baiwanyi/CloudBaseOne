/**
 * 订单列表分包页：按状态筛选本人订单并提供支付、物流、售后与评价入口。
 * 复用约定：页面只调用 services/mall/customer，订单归属由服务端从 scene_token 推导。
 * 关键约束：不传顾客编号，由服务端推导；订单状态文案复用 utils/format，支付与售后均走服务端校验。
 */
import { orderStatusLabel } from '../../../utils/format'
import { requestSubscribe } from '../../../utils/subscribe'
import { fetchOrders } from '../../../services/mall/customer'

const STATUS_TABS = [
    { label: '全部', value: '' },
    { label: '待支付', value: 'PENDING_PAY' },
    { label: '待发货', value: 'PENDING_SHIP' },
    { label: '已发货', value: 'SHIPPED' },
    { label: '已完成', value: 'COMPLETED' },
]

Page({
    data: { tabs: STATUS_TABS, activeTab: 0, items: [], isLoading: false, message: '' },
    onShow() {
        this.loadOrders()
    },
    async loadOrders() {
        this.setData({ isLoading: true, message: '' })
        try {
            const status = STATUS_TABS[this.data.activeTab].value
            const result = await fetchOrders({ ...(status ? { status } : {}), page: 1, pageSize: 50 })
            const items = (result.items || []).map((item) => ({ ...item, statusLabel: orderStatusLabel(item.status) }))
            this.setData({ items, isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    handleTabChange(event) {
        this.setData({ activeTab: Number(event.detail.value) }, () => this.loadOrders())
    },
    handleRefresh() {
        this.loadOrders()
    },
    handlePay(event) {
        const orderNo = event.currentTarget.dataset.orderNo
        wx.navigateTo({ url: `/packages/mall/pay/index?orderNo=${orderNo}` })
    },
    handleLogistics(event) {
        const orderNo = event.currentTarget.dataset.orderNo
        wx.navigateTo({ url: `/packages/mall/logistics/index?orderNo=${orderNo}` })
    },
    handleAfterSale(event) {
        const orderId = event.currentTarget.dataset.orderId
        wx.navigateTo({ url: `/packages/mall/aftersale/index?orderId=${orderId}` })
    },
    handleReview(event) {
        const { orderId, spuId, skuId } = event.currentTarget.dataset
        wx.navigateTo({ url: `/packages/mall/review/index?orderId=${orderId}&spuId=${spuId}&skuId=${skuId}` })
    },
    async handleSubscribe() {
        try {
            const result = await requestSubscribe()
            this.setData({ message: `订阅结果：同意 ${result.accepted}、拒绝 ${result.rejected}、禁用 ${result.banned}` })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
})
