/**
 * 收货地址分包页：顾客态地址列表、新增/编辑与删除，手机号遵循单独同意与隐私授权同步。
 * 复用约定：页面只调用 services/mall/customer，顾客身份由服务端从 scene_token 推导。
 * 关键约束：不传租户或顾客编号，身份由服务端推导；手机号格式与必填项校验前置。
 */
import { ensurePrivacyAuthorization, handleAgreePrivacy as agreePrivacy, openPrivacyContract } from '../../../utils/privacy'
import { deleteAddress, fetchAddressList, upsertAddress } from '../../../services/mall/customer'
import { upsertConsent } from '../../../services/mall/compliance'

function validateForm(form) {
    if (!form.receiver.trim()) return '请填写收货人'
    if (!/^1\d{10}$/.test(form.phone.trim())) return '手机号格式不合法'
    if (!form.detail.trim()) return '请填写详细地址'
    return ''
}

Page({
    data: {
        items: [], form: { id: undefined, receiver: '', phone: '', region: '', detail: '', isDefault: false },
        showForm: false, showPrivacy: false, message: '', isLoading: false,
    },
    onShow() {
        this.loadList()
    },
    async loadList() {
        this.setData({ isLoading: true, message: '' })
        try {
            const result = await fetchAddressList()
            this.setData({ items: result.items || [], isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    async handleCreate() {
        if (!(await ensurePrivacyAuthorization())) {
            this.setData({ showPrivacy: true })
            return
        }
        this.setData({ form: { id: undefined, receiver: '', phone: '', region: '', detail: '', isDefault: false }, showForm: true })
    },
    handleEdit(event) {
        const item = event.currentTarget.dataset.item
        this.setData({ form: { ...item }, showForm: true })
    },
    handleFieldChange(event) {
        const field = event.currentTarget.dataset.field
        this.setData({ [`form.${field}`]: event.detail.value })
    },
    handleDefaultChange(event) {
        this.setData({ 'form.isDefault': event.detail.value })
    },
    async handleSubmit() {
        const form = this.data.form
        const invalid = validateForm(form)
        if (invalid) {
            this.setData({ message: invalid })
            return
        }
        this.setData({ isLoading: true, message: '' })
        try {
            await upsertAddress(form)
            this.setData({ showForm: false, isLoading: false })
            await this.loadList()
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    async handleDelete(event) {
        try {
            await deleteAddress(Number(event.currentTarget.dataset.id))
            await this.loadList()
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    async handleAgreePrivacy() {
        agreePrivacy()
        try {
            await upsertConsent('PHONE_NUMBER', 'v1', true)
        } catch (error) {
            this.setData({ message: error.message })
        }
    },
    openPrivacyContract,
})
