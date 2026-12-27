/**
 * 收银台分包页：按 §12.8 实现 1-Tap 收银流、三档自适应布局与服务端应付试算。
 * 复用约定：页面只调用 services/terminal 与 services/mall，跨页草稿经 behaviors/store 发布。
 * 关键约束：价格与折扣上限由服务端试算与角色校验；断点切换保留订单草稿与扫码输入态；PC 不直连外设。
 */
import { getStore, storeBehavior } from '../../../behaviors/store'
import { reportSummary } from '../../../utils/monitor'
import { handleResponsiveResize } from '../../../utils/responsive'
import { fetchHome } from '../../../services/mall'
import { previewPos, pushDisplayState, requestPosAuthorization } from '../../../services/terminal'

const LOCAL_SNAPSHOT_KEY = 'localSkuSnapshot'
let seq = 0

function nextLineId() {
    seq += 1
    return `line-${Date.now()}-${seq}`
}

Page({
    behaviors: [storeBehavior],
    data: {
        breakpoint: 'xs', deviceClass: 'phone',
        payMode: 'SCAN', barcode: '', keyword: '',
        categories: [], products: [], activeCategory: '',
        lines: [], discountCents: 0, roundCents: 0, preview: null,
        showCart: false, showAuth: false, authReason: '',
        message: '', isLoading: false, isOffline: false, pendingSync: 0,
        storeId: Number(wx.getStorageSync('terminalStoreId')) || 1, displayState: 'IDLE',
    },
    onLoad() {
        const store = getStore()
        this.setData({
            breakpoint: store.responsive?.breakpoint || 'xs',
            deviceClass: store.responsive?.deviceClass || 'phone',
            isOffline: store.isOffline === true,
            pendingSync: store.syncQueue?.length || 0,
        })
        this.loadProducts()
    },
    onShow() {
        const store = getStore()
        this.setData({
            breakpoint: store.responsive?.breakpoint || 'xs',
            deviceClass: store.responsive?.deviceClass || 'phone',
            isOffline: store.isOffline === true,
            pendingSync: store.syncQueue?.length || 0,
        })
    },
    onResize(event) {
        handleResponsiveResize(this, event, (state) => {
            this.setData({ breakpoint: state.breakpoint, deviceClass: state.deviceClass })
        })
    },
    onStoreChange(key, value) {
        if (key === 'responsive') this.setData({ breakpoint: value.breakpoint, deviceClass: value.deviceClass })
        if (key === 'isOffline') this.setData({ isOffline: value })
        if (key === 'syncQueue') this.setData({ pendingSync: (value || []).length })
    },
    async loadProducts() {
        try {
            const result = await fetchHome({ page: 1, pageSize: 100 })
            const items = result.items || []
            const categories = result.categories || []
            this.setData({ products: items, categories, activeCategory: categories[0]?.name || '' })
            wx.setStorageSync(LOCAL_SNAPSHOT_KEY, { items, categories, savedAt: Date.now() })
        } catch (error) {
            const snapshot = wx.getStorageSync(LOCAL_SNAPSHOT_KEY)
            if (snapshot && Array.isArray(snapshot.items)) {
                this.setData({ products: snapshot.items, categories: snapshot.categories || [], isOffline: true })
            }
            this.setData({ message: error.message })
        }
    },
    async updateDisplayState(state) {
        if (this.data.isOffline) return
        try {
            await pushDisplayState(this.data.storeId, state)
            this.setData({ displayState: state })
        } catch (error) {
            reportSummary('display_state_failed', { requestId: error?.requestId || '' })
        }
    },
    handlePayMode(event) {
        const payMode = event.detail.value
        this.setData({ payMode })
        this.updateDisplayState(payMode === 'QR' ? 'QR_READY' : 'IDLE')
    },
    handleBarcode(event) {
        this.setData({ barcode: event.detail.value })
    },
    handleKeyword(event) {
        this.setData({ keyword: event.detail.value })
    },
    handleCategory(event) {
        this.setData({ activeCategory: event.currentTarget.dataset.name })
    },
    handleScan() {
        wx.scanCode({
            onlyFromCamera: false,
            success: (res) => {
                const code = res.result || ''
                this.setData({ barcode: code })
                this.addByBarcode(code)
            },
            fail: () => this.setData({ message: '扫码已取消' }),
        })
    },
    addByBarcode(code) {
        const product = this.data.products.find((item) => item.code === code || String(item.id) === code)
        if (!product) {
            this.setData({ message: '未找到对应条码商品' })
            return
        }
        this.addProduct(product)
    },
    addProduct(product) {
        const lines = [...this.data.lines]
        const existing = lines.find((line) => line.skuId === product.id)
        if (existing) {
            existing.quantity += 1
        } else {
            lines.push({
                lineId: nextLineId(), skuId: product.id, spuId: product.id,
                title: product.title, priceCents: product.priceCents ?? product.suggestPriceCents ?? 0,
                quantity: 1,
            })
        }
        this.setData({ lines })
        wx.vibrateShort?.({ type: 'light' })
        this.refreshPreview()
    },
    handleTapProduct(event) {
        const product = event.currentTarget.dataset.product
        this.addProduct(product)
    },
    handleQuantity(event) {
        const lineId = event.currentTarget.dataset.lineId
        const quantity = Number(event.detail.value)
        if (!Number.isFinite(quantity)) return
        const lines = this.data.lines.map((line) =>
            line.lineId === lineId ? { ...line, quantity: Math.max(0, Math.min(999, Math.floor(quantity))) } : line,
        ).filter((line) => line.quantity > 0)
        this.setData({ lines })
        this.refreshPreview()
    },
    handleRemove(event) {
        const lines = this.data.lines.filter((line) => line.lineId !== event.currentTarget.dataset.lineId)
        this.setData({ lines })
        this.refreshPreview()
    },
    handleClear() {
        this.setData({ lines: [], discountCents: 0, roundCents: 0, preview: null })
    },
    handleDiscountInput(event) {
        this.setData({ discountCents: Math.max(0, Math.round(Number(event.detail.value || 0) * 100)) })
        this.refreshPreview()
    },
    handleRoundInput(event) {
        this.setData({ roundCents: Math.max(0, Math.round(Number(event.detail.value || 0) * 100)) })
        this.refreshPreview()
    },
    async refreshPreview() {
        if (this.data.lines.length === 0) {
            this.setData({ preview: null })
            return
        }
        try {
            const preview = await previewPos({
                items: this.data.lines.map((line) => ({ skuId: line.skuId, quantity: line.quantity })),
                discountCents: this.data.discountCents,
                roundCents: this.data.roundCents,
            })
            this.setData({ preview, message: '' })
        } catch (error) {
            if (error.code === 'AUTH_LIMIT_EXCEEDED' || error.code === 'AUTHORIZATION_REQUIRED') {
                this.setData({ showAuth: true, authReason: error.message })
            } else {
                this.setData({ message: error.message })
            }
        }
    },
    async handleAuthorize() {
        try {
            await requestPosAuthorization({
                reason: this.data.authReason,
                lines: this.data.lines.map((line) => ({ skuId: line.skuId, quantity: line.quantity })),
            })
            this.setData({ showAuth: false })
            await this.refreshPreview()
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    handleToggleCart() {
        this.setData({ showCart: !this.data.showCart })
    },
    handleAuthCancel() {
        this.setData({ showAuth: false })
    },
    handleCheckout() {
        if (this.data.lines.length === 0) return
        this.updateDisplayState('PAID')
        this.setData({ message: `待收款 ${(this.data.preview?.payableCents || 0) / 100} 元` })
    },
})
