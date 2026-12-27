/**
 * 收款接龙分包页：解析接龙活动、填写报名信息并提交，查询本人报名记录。
 * 复用约定：页面只调用 services/growth，顾客身份由服务端从 scene_token 推导。
 * 关键约束：不传金额以外的业务敏感字段给订单端；报名内容经服务端内容安全检测前置，命中不回显原文。
 */
import { ensurePrivacyAuthorization, handleAgreePrivacy as agreePrivacy, openPrivacyContract } from '../../../utils/privacy'
import { upsertConsent } from '../../../services/mall/compliance'
import { fetchCollectionRecords, resolveCollection, submitCollection } from '../../../services/growth'

Page({
    data: {
        sceneCode: '', activities: [], activityId: null, buyerName: '', buyerMobile: '',
        amountYuan: '', records: [], showPrivacy: false, message: '', isLoading: false,
    },
    onLoad(options) {
        this.setData({ sceneCode: options.sceneCode || '' })
        this.load()
    },
    async load() {
        this.setData({ isLoading: true, message: '' })
        try {
            const [resolved, records] = await Promise.all([resolveCollection(this.data.sceneCode), fetchCollectionRecords()])
            const activities = resolved.items || []
            this.setData({ activities, records: records.items || [], isLoading: false })
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
        }
    },
    handleSelect(event) {
        this.setData({ activityId: Number(event.currentTarget.dataset.id) })
    },
    handleField(event) {
        this.setData({ [event.currentTarget.dataset.field]: event.detail.value })
    },
    async handleSubmit() {
        if (!(await ensurePrivacyAuthorization())) {
            this.setData({ showPrivacy: true })
            return
        }
        const amountCents = Math.round(Number(this.data.amountYuan) * 100)
        if (!this.data.activityId || !this.data.buyerName.trim() || !/^1\d{10}$/.test(this.data.buyerMobile)
            || !Number.isSafeInteger(amountCents) || amountCents <= 0) {
            this.setData({ message: '请完整填写活动、姓名、手机号与金额' })
            return
        }
        this.setData({ isLoading: true, message: '' })
        try {
            await submitCollection({
                activityId: this.data.activityId,
                amountCents,
                buyerName: this.data.buyerName.trim(),
                buyerMobile: this.data.buyerMobile.trim(),
            })
            this.setData({ message: '报名已提交', isLoading: false })
            await this.load()
        } catch (error) {
            this.setData({ message: error.message, isLoading: false })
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
