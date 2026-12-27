/**
 * 打印任务页：拉取服务端待打任务并按设备协议写入小票或杯贴，支持手动补打审计。
 * 复用约定：任务与内容快照来自 services/terminal，端侧不保存密钥；仅执行 RECEIPT/CUP_LABEL。
 * 关键约束：打印成功或失败都必须回执；小票内容不含收货手机号与 openid；MALL_ORDER 由 Web 浏览器打印。
 */
import { connectBleAndWrite, writeTcp9100 } from '../../utils/printer'
import { fetchPendingPrint, reprintTask, reportPrint } from '../../services/terminal'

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
    if (snapshot.receiverName) lines.push(snapshot.receiverName)
    if (snapshot.receiverAddr) lines.push(snapshot.receiverAddr)
    return `${lines.join('\n')}\n`
}

function isExecutable(task) {
    return task.printType === 'RECEIPT' || task.printType === 'CUP_LABEL'
}

Page({
    data: { tasks: [], message: '', isLoading: false },
    onLoad() {
        this.loadPending()
    },
    onHide() {
        this._inBackground = true
        this._pendingPrintIds = [...(this._activePrintIds || [])]
    },
    onShow() {
        this._inBackground = false
        const pending = this._pendingPrintIds || []
        this._pendingPrintIds = []
        for (const taskId of pending) {
            this.handlePrint({ currentTarget: { dataset: { taskId } } })
        }
    },
    async loadPending() {
        this.setData({ isLoading: true })
        try {
            const result = await fetchPendingPrint(20)
            this.setData({ tasks: (result.items || []).filter(isExecutable), message: '', isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    async handlePrint(event) {
        const taskId = Number(event.currentTarget.dataset.taskId)
        const task = this.data.tasks.find((item) => item.id === taskId)
        if (!task || !isExecutable(task)) return
        this._activePrintIds = Array.from(new Set([...(this._activePrintIds || []), taskId]))
        try {
            if (this._inBackground) return
            const content = formatSnapshot(task.contentSnapshot || {})
            if (task.protocol === 'BLE') {
                const device = wx.getStorageSync('bleDevice') || {}
                await connectBleAndWrite(device.deviceId, device.serviceId, device.characteristicId, content)
            } else {
                const parts = String(task.deviceKey || '').split(':')
                const printer = wx.getStorageSync('offlinePrinter') || {}
                const prefixes = Array.isArray(task.allowedPrefixes)
                    ? task.allowedPrefixes
                    : Array.isArray(printer.storePrefixes) ? printer.storePrefixes : []
                await writeTcp9100(parts[0] || '127.0.0.1', Number(parts[1]) || 9100, content, prefixes)
            }
            await reportPrint({ taskId, success: true, deviceResult: 'OK' })
            this.setData({ message: `任务 #${taskId} 打印成功` })
            await this.loadPending()
        } catch (error) {
            if (this._inBackground) return
            try {
                await reportPrint({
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
        } finally {
            this._activePrintIds = (this._activePrintIds || []).filter((id) => id !== taskId)
        }
    },
    async handleReprint(event) {
        const taskId = Number(event.currentTarget.dataset.taskId)
        try {
            await reprintTask(taskId, '手动补打')
            this.setData({ message: `任务 #${taskId} 已登记补打审计` })
            await this.loadPending()
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
})
