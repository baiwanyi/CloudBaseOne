/**
 * 场景域服务封装：场景短码解析与启动预拉取聚合请求。
 * 复用约定：复用 utils/scene 的登录态缓存与 utils/request 的公开请求，返回 V4 result 解包后的业务数据。
 * 关键约束：端侧不传 tenant_id；仅接受服务端签发的 scene_token，不自行构造身份标识。
 */
import { ensureLoginSession, getSceneToken } from '../../utils/scene'
import { postPublic } from '../../utils/request'

export function recordSceneVisit(sceneCode, visitorKey) {
    return postPublic('/marketing/public/scene/visit', { sceneCode, visitorKey })
}

export function resolveSceneCode(code, wxLoginCode) {
    return postPublic('/scene/public/code/resolve', { code, wxLoginCode })
}

export async function fetchPrefetch(modules = []) {
    const sceneToken = getSceneToken()
    const wxLoginCode = sceneToken ? await ensureLoginSession() : undefined
    return postPublic('/scene/public/prefetch', {
        sceneCode: getApp().globalData.sceneCode || undefined,
        sceneToken: sceneToken || undefined,
        wxLoginCode,
        modules,
    })
}
