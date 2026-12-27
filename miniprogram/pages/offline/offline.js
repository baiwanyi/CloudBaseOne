/**
 * 离线草稿页：本地缓存离线事件，恢复网络后按 client_event_id 幂等补录。
 * 复用约定：补录经 /service/business/offline/submit 会话鉴权端点提交至 PG 队列。
 * 关键约束：仅成功补录的条目移出本地队列，异常条目保留等待下次重试。
 */
import { post } from '../../utils/request'

const STORAGE_KEY = 'offlineQueue'

Page({
    data: { queue: [], clientEventId: '', payloadText: '', message: '' },
    onLoad() {
        this.setData({ queue: wx.getStorageSync(STORAGE_KEY) || [] })
    },
    handleEventId(event) {
        this.setData({ clientEventId: event.detail.value })
    },
    handlePayload(event) {
        this.setData({ payloadText: event.detail.value })
    },
    handleAdd() {
        const clientEventId = this.data.clientEventId.trim()
        if (!clientEventId) {
            this.setData({ message: '请填写事件标识' })
            return
        }
        let payload = {}
        if (this.data.payloadText.trim()) {
            try {
                payload = JSON.parse(this.data.payloadText)
            } catch (_error) {
                this.setData({ message: '载荷不是合法 JSON' })
                return
            }
        }
        const queue = [...this.data.queue, { clientEventId, payload }]
        wx.setStorageSync(STORAGE_KEY, queue)
        this.setData({ queue, clientEventId: '', payloadText: '', message: '已加入离线队列' })
    },
    async handleSync() {
        const queue = this.data.queue
        const remaining = []
        for (const item of queue) {
            try {
                await post('/service/business/offline/submit', item)
            } catch (error) {
                remaining.push(item)
                this.setData({ message: `补录暂停：${error.message}` })
                break
            }
        }
        wx.setStorageSync(STORAGE_KEY, remaining)
        this.setData({ queue: remaining, message: remaining.length === 0 ? '离线队列已全部补录' : this.data.message })
    },
})
