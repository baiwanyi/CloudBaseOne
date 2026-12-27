/**
 * 顾客合规服务封装：单独同意/撤回、同意记录、数据可携带性导出与会员注销匿名化。
 * 复用约定：复用 services/mall/customer 的 customerAuth，顾客身份由服务端从 scene_token 推导。
 * 关键约束：端侧不传租户或顾客编号；同意留痕不可删除，撤回仅置 revoked_at；注销后清理本地身份缓存。
 */
import { postPublic } from '../../utils/request'
import { customerAuth } from './customer'

async function compliancePost(path, payload = {}) {
    const auth = await customerAuth()
    return postPublic(path, { ...auth, ...payload })
}

export function upsertConsent(consentType, version, agreed) {
    return compliancePost('/product/public/mall/consent/upsert', { consentType, version, agreed })
}

export function fetchConsents() {
    return compliancePost('/product/public/mall/consent/list')
}

export function exportCustomerData() {
    return compliancePost('/product/public/mall/data/export')
}

export function anonymizeCustomer() {
    return compliancePost('/product/public/mall/account/anonymize')
}
