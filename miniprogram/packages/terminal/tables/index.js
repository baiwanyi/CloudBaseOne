/**
 * 桌台点单分包页：桌码扫码、开台、加菜、合单与清台。
 * 复用约定：页面只调用 services/terminal；桌台与订单状态由服务端校验。
 * 关键约束：仅店员/店长会话可调用，端侧不传租户编号；扫码仅解析桌码不推断业务数据。
 */
import {
    addTableItems, clearTable, listTables, mergeTable, openTable, reserveTable,
} from '../../../services/terminal'

Page({
    data: {
        tableId: '', mainOrderId: '', reserveAt: '', items: [], tables: [], message: '', isLoading: false,
    },
    onShow() {
        this.loadTables()
    },
    async loadTables() {
        try {
            const result = await listTables(null)
            this.setData({ tables: result.items || [] })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    handleScan() {
        wx.scanCode({
            success: (res) => {
                const tableId = Number(res.result)
                if (!Number.isSafeInteger(tableId) || tableId <= 0) {
                    this.setData({ message: '桌码格式不正确' })
                    return
                }
                this.setData({ tableId: String(tableId) })
            },
            fail: () => this.setData({ message: '扫码已取消' }),
        })
    },
    handleTable(event) {
        this.setData({ tableId: String(event.currentTarget.dataset.id) })
    },
    async handleOpen() {
        const tableId = Number(this.data.tableId)
        if (!Number.isSafeInteger(tableId) || tableId <= 0) {
            this.setData({ message: '请先扫码或选择桌台' })
            return
        }
        this.setData({ isLoading: true, message: '' })
        try {
            const result = await openTable({ tableId })
            this.setData({ items: result.items || [], isLoading: false })
            await this.loadTables()
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    async handleAdd() {
        const tableId = Number(this.data.tableId)
        if (!Number.isSafeInteger(tableId) || tableId <= 0) {
            this.setData({ message: '请先开台' })
            return
        }
        this.setData({ isLoading: true, message: '' })
        try {
            const result = await addTableItems({ tableId, items: this.data.items })
            this.setData({ items: result.items || [], isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    async handleMerge() {
        const mainOrderId = Number(this.data.mainOrderId)
        if (!Number.isSafeInteger(mainOrderId) || mainOrderId <= 0) {
            this.setData({ message: '请填写主单编号' })
            return
        }
        try {
            await mergeTable({ tableId: Number(this.data.tableId), mainOrderId })
            this.setData({ message: '合单成功' })
            await this.loadTables()
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    async handleClear() {
        try {
            await clearTable(Number(this.data.tableId))
            this.setData({ items: [], message: '清台成功' })
            await this.loadTables()
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    handleMainOrder(event) {
        this.setData({ mainOrderId: event.detail.value })
    },
    handleReserveAt(event) {
        this.setData({ reserveAt: event.detail.value })
    },
    async handleReserve() {
        const tableId = Number(this.data.tableId)
        if (!Number.isSafeInteger(tableId) || tableId <= 0 || !this.data.reserveAt.trim()) {
            this.setData({ message: '请先选择桌台并填写期望自取时间' })
            return
        }
        try {
            await reserveTable({ tableId, reserveAt: this.data.reserveAt.trim() })
            this.setData({ message: '预约自取时段已记录（不触发支付或物流）' })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
})
