/**
 * 门店终端服务封装：打印、离线降级、分级同步、收银、桌台与扫码建档端点统一经 services 访问。
 * 复用约定：全部走 utils/request 的 post（Bearer 会话令牌），页面不直接拼接网关路径。
 * 关键约束：端侧不保存内部密钥；强一致数据立即提交，可延迟数据按 sync_level 批量推送。
 */
import { post } from '../../utils/request'

export function fetchPendingPrint(limit = 20) {
    return post('/terminal/business/print/pending', { limit })
}

export function reportPrint(payload) {
    return post('/terminal/business/print/report', payload)
}

export function reprintTask(taskId, reason) {
    return post('/terminal/business/print/reprint', { taskId, reason })
}

export function offlineHealth() {
    return post('/service/business/offline/health', {})
}

export function offlineDraftStatus(limit = 50) {
    return post('/service/business/offline/draft-status', { limit })
}

export function offlineSyncDraft(payload) {
    return post('/service/business/offline/sync-draft', payload)
}

export function submitOffline(payload) {
    return post('/service/business/offline/submit', payload)
}

export function listOffline(limit = 50) {
    return post('/service/business/offline/list', { limit })
}

export function syncPush(payload) {
    return post('/service/business/sync/push', payload)
}

export function syncStatus(status = 0) {
    return post('/service/business/sync/status', { status })
}

export function approveOfflineDraft(payload) {
    return post('/service/admin/offline/approve', payload)
}

export function previewPos(payload) {
    return post('/order/pos/checkout/preview', payload)
}

export function requestPosAuthorization(payload) {
    return post('/order/pos/authorization/request', payload)
}

export function listTables(storeId) {
    return post('/order/tables/list', { storeId })
}

export function openTable(payload) {
    return post('/order/tables/open', payload)
}

export function addTableItems(payload) {
    return post('/order/tables/add-items', payload)
}

export function mergeTable(payload) {
    return post('/order/tables/merge', payload)
}

export function clearTable(tableId) {
    return post('/order/tables/clear', { tableId })
}

export function reserveTable(payload) {
    return post('/order/tables/reservation', payload)
}

export function pushDisplayState(storeId, state) {
    return post('/service/public/display/state', { storeId, state })
}

export function upsertProduct(payload) {
    return post('/product/products/upsert', payload)
}

export function upsertCategory(payload) {
    return post('/product/categories/upsert', payload)
}
