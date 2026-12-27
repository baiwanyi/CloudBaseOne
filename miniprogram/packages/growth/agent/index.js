/**
 * 代理商中心分包页：按 openid 业务身份申请入网、查看 5 步入驻引导与业绩/佣金/提现状态。
 * 复用约定：页面只调用 services/growth，审核与提现审批保留在 Web 后台。
 * 关键约束：身份证与收款账户仅加密存储且前端不回显；入网内容经服务端内容安全检测前置。
 */
import { applyAgent, fetchAgentDashboard, resolveAgent } from '../../../services/growth'

const STEPS = ['IDENTITY', 'CONTRACT', 'PAYOUT', 'GUIDE', 'DONE']

Page({
    data: {
        steps: STEPS, name: '', phone: '', item: null, isLoading: false, message: '',
    },
    onShow() {
        this.load()
    },
    async load() {
        this.setData({ isLoading: true, message: '' })
        try {
            const [resolved, dashboard] = await Promise.all([resolveAgent(), fetchAgentDashboard()])
            this.setData({ item: resolved.item || dashboard.item || null, isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    handleField(event) {
        this.setData({ [event.currentTarget.dataset.field]: event.detail.value })
    },
    async handleApply() {
        if (!this.data.name.trim() || !/^1\d{10}$/.test(this.data.phone.trim())) {
            this.setData({ message: '请填写真实姓名与手机号' })
            return
        }
        this.setData({ isLoading: true, message: '' })
        try {
            await applyAgent({ name: this.data.name.trim(), phone: this.data.phone.trim() })
            this.setData({ message: '入网申请已提交', isLoading: false })
            await this.load()
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
})
