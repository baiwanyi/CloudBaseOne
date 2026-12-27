/**
 * 通知与订阅服务封装：服务端模板白名单与授权三态留痕。
 * 复用约定：模板列表公开只读，授权记录复用 services/mall/customer 的 customerAuth。
 * 关键约束：模板 ID 仅由服务端下发；端侧不自行构造模板 ID，ban 态不再提示且不重试。
 */
import { postPublic } from '../../utils/request'
import { customerAuth } from '../mall/customer'

export function fetchSubscribeTemplates() {
    return postPublic('/service/public/notify/templates', {})
}

export async function recordSubscribeConsent(templateId, status) {
    const auth = await customerAuth()
    return postPublic('/service/public/notify/subscribe-record', { ...auth, templateId, status })
}
