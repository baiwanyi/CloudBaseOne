/**
 * 扫码录入与分类维护分包页：wx.scanCode 仅带出条码，名称/价格/规格手工填写。
 * 复用约定：页面只调用 services/terminal；不查外部商品库、不引入 OCR。
 * 关键约束：店长/店员会话权限由服务端校验；价格以整数分提交，端侧不传租户编号。
 */
import { upsertCategory, upsertProduct } from '../../../services/terminal'

Page({
    data: {
        barcode: '', title: '', priceYuan: '', specName: '', specValue: '',
        categoryName: '', parentName: '', message: '', isLoading: false,
    },
    handleScan() {
        wx.scanCode({
            success: (res) => this.setData({ barcode: res.result || '', message: '已识别条码，请补全商品信息' }),
            fail: () => this.setData({ message: '扫码已取消' }),
        })
    },
    handleField(event) {
        this.setData({ [event.currentTarget.dataset.field]: event.detail.value })
    },
    async handleSaveProduct() {
        const priceCents = Math.round(Number(this.data.priceYuan) * 100)
        if (!this.data.barcode.trim() || !this.data.title.trim() || !Number.isSafeInteger(priceCents) || priceCents < 0) {
            this.setData({ message: '请扫码并填写名称与合法价格' })
            return
        }
        this.setData({ isLoading: true, message: '' })
        try {
            await upsertProduct({
                code: this.data.barcode.trim(),
                title: this.data.title.trim(),
                priceCents,
                specName: this.data.specName.trim(),
                specValue: this.data.specValue.trim(),
                categoryName: this.data.categoryName.trim(),
            })
            this.setData({ message: '商品建档成功', isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    async handleSaveCategory() {
        if (!this.data.categoryName.trim()) {
            this.setData({ message: '请填写分类名称' })
            return
        }
        this.setData({ isLoading: true, message: '' })
        try {
            await upsertCategory({
                name: this.data.categoryName.trim(),
                parentName: this.data.parentName.trim() || null,
            })
            this.setData({ message: '分类保存成功', isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
})
