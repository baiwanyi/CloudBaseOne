/**
 * 商城商品详情：读取公开白名单详情、规格库存三态、售后模板 AST 并加入本地单门店购物车。
 * 复用约定：页面只调用 services/，售后模板由服务端编译为受信任节点白名单 AST 后以 rich-text 渲染。
 * 关键约束：购物车行绑定 sceneCode/storeId 且仅存展示字段；价格与库存以服务端为准，售罄置灰。
 */
import { getStore, storeBehavior } from '../../../behaviors/store'
import { reportSummary } from '../../../utils/monitor'
import { handleResponsiveResize } from '../../../utils/responsive'
import { getSceneToken } from '../../../utils/scene'
import { fetchAfterSaleTemplate } from '../../../services/content'
import { addViewHistory, toggleFavorite } from '../../../services/mall/discovery'
import { fetchDetail, fetchStockState } from '../../../services/mall'

const RICH_TAGS = { p: 'p', h2: 'h2', h3: 'h3', li: 'li', a: 'a', img: 'img' }

function toRichNodes(ast) {
    return (ast || []).map((node) => {
        const name = RICH_TAGS[node.type]
        if (!name) return null
        const attrs = {}
        if (node.src) attrs.src = node.src
        if (node.href) attrs.href = node.href
        if (node.alt) attrs.alt = node.alt
        return { name, attrs, children: node.text ? [{ type: 'text', text: node.text }] : [] }
    }).filter(Boolean)
}

Page({
    behaviors: [storeBehavior],
    data: {
        item: null, skuIndex: 0, quantity: 1, message: '', richNodes: [],
        isSoldOut: false, isLoading: false, breakpoint: 'xs', stockState: '', isFavorited: false,
    },
    onLoad(options) {
        this.spuId = Number(options.spuId)
        this.loadDetail()
        if (getSceneToken()) {
            addViewHistory('SPU', this.spuId).catch((error) => {
                reportSummary('view_history_failed', { requestId: error?.requestId || '' })
            })
        }
    },
    onShow() {
        this.setData({ breakpoint: getStore().responsive?.breakpoint || 'xs' })
        if (this.spuId) this.refreshStockState()
    },
    async refreshStockState() {
        try {
            const result = await fetchStockState(this.spuId)
            const stockState = result.stockState || ''
            this.setData({ stockState, isSoldOut: stockState === 'SOLD_OUT' })
        } catch (error) {
            reportSummary('stock_state_failed', { requestId: error?.requestId || '' })
        }
    },
    onResize(event) {
        handleResponsiveResize(this, event, (state) => this.setData({ breakpoint: state.breakpoint }))
    },
    onStoreChange(key, value) {
        if (key === 'responsive') this.setData({ breakpoint: value.breakpoint })
    },
    async loadDetail() {
        this.setData({ isLoading: true, message: '' })
        try {
            const result = await fetchDetail(this.spuId)
            const item = result.item || null
            const skus = item && Array.isArray(item.skus) ? item.skus : []
            const isSoldOut = skus.length > 0 && skus.every((sku) => sku.stockState === 'SOLD_OUT' || sku.stock <= 0)
            this.setData({
                item,
                isSoldOut,
                isLoading: false,
                message: result.empty ? `商品不可用（${result.emptyReason || 'PRODUCT_NOT_AVAILABLE'}）` : '',
            })
            fetchAfterSaleTemplate(this.spuId).then((template) => {
                this.setData({ richNodes: toRichNodes(template.nodes) })
            }).catch((error) => {
                reportSummary('aftersale_template_failed', { requestId: error?.requestId || '' })
            })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    handleSku(event) {
        this.setData({ skuIndex: Number(event.currentTarget.dataset.index) })
    },
    handleQuantity(event) {
        const parsed = Number(event.detail.value)
        this.setData({ quantity: Number.isFinite(parsed) ? Math.max(1, Math.min(999, Math.floor(parsed))) : 1 })
    },
    handleAddCart() {
        const item = this.data.item
        const skus = item && Array.isArray(item.skus) ? item.skus : []
        const sku = skus[this.data.skuIndex]
        if (!sku || sku.stockState === 'SOLD_OUT' || sku.stock <= 0) {
            this.setData({ message: '该商品无可购买 SKU' })
            return
        }
        const store = getStore()
        const sceneCode = store.sceneCode || wx.getStorageSync('mallSceneCode') || ''
        const storeId = store.scene?.storeId ?? null
        const cart = wx.getStorageSync('mallCart') || []
        const existing = cart.find((line) => line.skuId === sku.id)
        if (existing) {
            existing.quantity = Math.min(999, existing.quantity + this.data.quantity)
        } else {
            cart.push({
                skuId: sku.id,
                quantity: this.data.quantity,
                spuId: item.id,
                title: item.title,
                specName: sku.specName,
                specValue: sku.specValue,
                priceCents: sku.priceCents,
                sceneCode,
                storeId,
            })
        }
        wx.setStorageSync('mallCart', cart)
        wx.showToast({ title: '已加入购物车' })
    },
    async handleFavorite() {
        if (!getSceneToken()) {
            this.setData({ message: '请先扫描商城场景码' })
            return
        }
        try {
            const result = await toggleFavorite('SPU', this.spuId)
            this.setData({ isFavorited: result.favorited === true })
            wx.showToast({ title: result.favorited ? '已收藏' : '已取消收藏' })
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    handleCheckout() {
        wx.navigateTo({ url: '/pages/mall/checkout/checkout' })
    },
})
