/**
 * 打印任务页：拉取服务端待打任务并按设备协议写入小票或杯贴。
 * 复用约定：任务与内容快照来自 /terminal/business/print/* 会话鉴权端点，端侧不保存密钥。
 * 关键约束：打印成功或失败都必须回执，便于服务端补打审计与重试。
 */
import { post } from '../../utils/request'
import { writeBleChunks, writeTcp9100 } from '../../utils/printer'

function formatSnapshot(snapshot) {
    const lines = [
        snapshot.orderNo || '',
        `商品金额：${(snapshot.goodsAmountCents || 0) / 100} 元`,
        `运费：${(snapshot.freightFeeCents || 0) / 100} 元`,
        `合计：${(snapshot.totalAmountCents || 0) / 100} 元`,
    ]
    for (const line of snapshot.lines || []) {
        lines.push(`${line.spuTitle} x${line.quantity} ${(line.totalCents || 0) / 100} 元`)
    }
    if (snapshot.receiverName) lines.push(`${snapshot.receiverName} ${snapshot.receiverPhone}`)
    if (snapshot.receiverAddr) lines.push(snapshot.receiverAddr)
    return `${lines.join('\n')}\n`
}

Page({
    data: { tasks: [], message: '', isLoading: false },
    onLoad() {
        this.loadPending()
    },
    async loadPending() {
        this.setData({ isLoading: true })
        try {
            const result = await post('/terminal/business/print/pending', { limit: 20 })
            this.setData({ tasks: result.items || [], message: '', isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    async handlePrint(event) {
        const taskId = Number(event.currentTarget.dataset.taskId)
        const task = this.data.tasks.find((item) => item.id === taskId)
        if (!task) return
        try {
            const content = formatSnapshot(task.contentSnapshot || {})
            if (task.protocol === 'BLE') {
                const device = wx.getStorageSync('bleDevice') || {}
                await writeBleChunks(device.deviceId, device.serviceId, device.characteristicId, content)
            } else {
                const parts = String(task.deviceKey || '').split(':')
                await writeTcp9100(parts[0] || '127.0.0.1', Number(parts[1]) || 9100, content)
            }
            await post('/terminal/business/print/report', {
                taskId,
                success: true,
                deviceResult: 'OK',
            })
            this.setData({ message: `任务 #${taskId} 打印成功` })
            await this.loadPending()
        } catch (error) {
            try {
                await post('/terminal/business/print/report', {
                    taskId,
                    success: false,
                    deviceResult: String(error.message || '设备写入失败').slice(0, 200),
                })
            } catch (reportError) {
                this.setData({ message: `回执失败：${reportError.message}` })
                return
            }
            this.setData({ message: `任务 #${taskId} 打印失败：${error.message}` })
            await this.loadPending()
        }
    },
})
