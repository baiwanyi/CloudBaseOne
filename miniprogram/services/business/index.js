/**
 * 经营与运营只读服务封装：经营看板、租户积分与外卖日终对账。
 * 复用约定：经 services/terminal 的会话体系使用 utils/request 的 post，页面不直接拼路径。
 * 关键约束：只读取服务端白名单聚合数据，金额与状态以服务端为准；会话失效由 401 单飞刷新恢复。
 */
import { post } from '../../utils/request'

export function fetchMiniDashboard() {
    return post('/service/public/mini/dashboard', {})
}

export function fetchMiniCredit() {
    return post('/service/public/mini/credit', {})
}

export function fetchTakeoutReconcile(date) {
    return post('/service/public/mini/takeout/reconcile', date ? { date } : {})
}
