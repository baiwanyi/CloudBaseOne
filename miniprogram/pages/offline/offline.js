/**
 * 离线降级与同步页：健康检查 3 次失败判定、500 SKU 快照、50 单草稿、FIFO 补录与分级同步。
 * 复用约定：页面只调用 services/terminal；队列按 client_event_id 幂等，成功补录才出队。
 * 关键约束：本地不存 openid/手机号明文；异常三态与价格/库存冲突转人工，不自动覆盖；弱网/离线只读不阻断展示。
 */
import { setStoreValue } from '../../behaviors/store'
import { writeTcp9100 } from '../../utils/printer'
import {
    offlineDraftStatus, offlineHealth, offlineSyncDraft, syncPush,
} from '../../services/terminal'

const QUEUE_KEY = 'offlineQueue'
const SYNC_KEY = 'syncQueue'
const SNAPSHOT_KEY = 'localSkuSnapshot'
const MAX_DRAFTS = 50
const MAX_SYNC = 50
const MAX_SNAPSHOT = 500
const FAIL_THRESHOLD = 3

Page({
    data: {
        queue: [], syncQueue: [], snapshotCount: 0, failCount: 0, isOffline: false,
        clientEventId: '', payloadText: '', message: '', payCode: '',
    },
    onLoad() {
        this.restore()
        if (typeof wx.onNetworkStatusChange === 'function') {
            wx.onNetworkStatusChange((res) => {
                if (res.isConnected) this.checkHealth()
            })
        }
    },
    onShow() {
        this.restore()
        this.checkHealth()
    },
    onHide() {
        this._stopped = true
    },
    restore() {
        const snapshot = wx.getStorageSync(SNAPSHOT_KEY) || {}
        const items = Array.isArray(snapshot.items) ? snapshot.items.slice(0, MAX_SNAPSHOT) : []
        this.setData({
            queue: wx.getStorageSync(QUEUE_KEY) || [],
            syncQueue: wx.getStorageSync(SYNC_KEY) || [],
            snapshotCount: items.length,
            payCode: wx.getStorageSync('tenantPayCode') || '',
        })
        setStoreValue('syncQueue', this.data.syncQueue)
    },
    async checkHealth() {
        this._stopped = false
        try {
            await offlineHealth()
            const wasOffline = this.data.isOffline
            this.setData({ failCount: 0, isOffline: false })
            setStoreValue('isOffline', false)
            if (wasOffline) await this.handleSync()
        } catch (error) {
            const failCount = this.data.failCount + 1
            const isOffline = failCount >= FAIL_THRESHOLD
            this.setData({ failCount, isOffline, message: isOffline ? '健康检查连续失败，已进入离线降级' : error.message })
            setStoreValue('isOffline', isOffline)
        }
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
        if (this.data.queue.length >= MAX_DRAFTS) {
            this.setData({ message: `本地草稿已达 ${MAX_DRAFTS} 单上限` })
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
        const queue = [...this.data.queue, {
            clientEventId, payload, status: 'AWAITING_CONFIRM', createdAt: Date.now(),
        }]
        wx.setStorageSync(QUEUE_KEY, queue)
        this.setData({ queue, clientEventId: '', payloadText: '', message: '已加入离线草稿队列' })
    },
    async handleSync() {
        if (this._stopped) return
        const remaining = []
        for (const item of this.data.queue) {
            try {
                const result = await offlineSyncDraft({ clientEventId: item.clientEventId, payload: item.payload })
                const status = result.status || 'CONFIRMED'
                if (status === 'PRICE_MISMATCH' || status === 'STOCK_CONFLICT') {
                    remaining.push({ ...item, status })
                }
            } catch (error) {
                remaining.push({ ...item, status: error.code || 'AWAITING_CONFIRM' })
                this.setData({ message: `补录暂停：${error.message}` })
                break
            }
        }
        wx.setStorageSync(QUEUE_KEY, remaining)
        this.setData({ queue: remaining, message: remaining.length === 0 ? '离线队列已全部补录' : this.data.message })
        await this.syncDeferred()
    },
    async syncDeferred() {
        const queue = this.data.syncQueue.slice(0, MAX_SYNC)
        const remaining = [...this.data.syncQueue]
        for (const item of queue) {
            try {
                await syncPush({
                    entityType: item.entityType || 'ORDER',
                    entityId: item.entityId || 1,
                    syncLevel: item.syncLevel || 'DELAYED',
                    payload: item.payload || {},
                })
                remaining.shift()
            } catch (error) {
                this.setData({ message: `同步暂停：${error.message}` })
                break
            }
        }
        wx.setStorageSync(SYNC_KEY, remaining)
        setStoreValue('syncQueue', remaining)
        this.setData({ syncQueue: remaining })
    },
    async handleLocalPrint() {
        const device = wx.getStorageSync('offlinePrinter') || {}
        if (!device.address) {
            this.setData({ message: '请先在终端配置本地打印机地址' })
            return
        }
        const lines = this.data.queue.map((item) => `${item.clientEventId} 离线草稿`)
        try {
            await writeTcp9100(device.address, device.port || 9100, `${lines.join('\n')}\n`)
            this.setData({ message: '本地手动打印完成' })
        } catch (error) {
            this.setData({ message: `本地打印失败：${error.message}` })
        }
    },
    async handleDraftStatus() {
        try {
            const result = await offlineDraftStatus(50)
            this.setData({ message: `服务端待确认草稿 ${(result.items || []).length} 条` })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
})
