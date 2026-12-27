/**
 * 运营增长服务封装：接龙活动解析/报名/本人记录与代理商入网/业绩看板。
 * 复用约定：复用 services/mall/customer 的 customerAuth，身份由服务端从 scene_token 推导。
 * 关键约束：端侧不传租户、openid 或顾客编号；提交内容须经服务端内容安全检测前置。
 */
import { postPublic } from '../../utils/request'
import { customerAuth } from '../mall/customer'

async function growthPost(path, payload = {}) {
    const auth = await customerAuth()
    return postPublic(path, { ...auth, ...payload })
}

export function resolveCollection(sceneCode) {
    return growthPost('/marketing/public/collection/resolve', { sceneCode })
}

export function submitCollection(payload) {
    return growthPost('/marketing/public/collection/submit', payload)
}

export function fetchCollectionRecords() {
    return growthPost('/marketing/public/collection/my-records')
}

export function applyAgent(payload) {
    return growthPost('/marketing/public/agent/apply', payload)
}

export function resolveAgent() {
    return growthPost('/marketing/public/agent/resolve')
}

export function fetchAgentDashboard() {
    return growthPost('/marketing/public/agent/dashboard')
}

export async function fetchMiniProgramCode(scene, page) {
    const auth = await customerAuth()
    return postPublic('/service/public/mini-program-code/get', { ...auth, scene, page })
}
