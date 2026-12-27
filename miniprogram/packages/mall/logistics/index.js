/**
 * 物流轨迹分包页：按订单归属读取脱敏物流状态与时间线。
 * 复用约定：页面只调用 services/mall/customer，后端校验订单归属后返回白名单字段。
 * 关键约束：不展示骑手联系方式与完整手机号；订单不属于当前顾客返回空态。
 */
import { fetchLogistics } from '../../../services/mall/customer'

Page({
    data: { orderNo: '', item: null, traces: [], isLoading: false, message: '' },
    onLoad(options) {
        this.setData({ orderNo: options.orderNo || '' })
        this.load()
    },
    async load() {
        this.setData({ isLoading: true, message: '' })
        try {
            const result = await fetchLogistics(this.data.orderNo)
            const item = result.item || null
            const tracking = item?.tracking || {}
            const traces = Array.isArray(tracking.traces)
                ? tracking.traces
                : Array.isArray(tracking.list)
                    ? tracking.list
                    : []
            this.setData({ item, traces, isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
})
