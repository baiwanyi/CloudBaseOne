/**
 * 登录封禁：按 IP 与账号双维度计数，达阈值临时封禁。
 * 复用约定：计数与封禁状态存 AuthStore，配置阈值由 AuthFunctionConfig 注入。
 * 关键约束：作用域键必须先规范化为 [A-Za-z0-9_-]，禁止冒号等分隔符进入文档主键；系统异常不静默吞。
 */
import type { AuthFunctionConfig } from './config'
import type { AuthStore, BlockDoc } from './store'

/** 规范化作用域键：非白名单字符替换为下划线，避免数据库 SDK 拒绝含分隔符的 ID */
export function normalizeScopeKey(raw: string): string {
    const normalized = raw.replace(/[^A-Za-z0-9_-]/g, '_')
    return normalized.slice(0, 128)
}

/** 判断某作用域是否处于有效封禁期；异常上抛由调用方归一，不静默放行 */
export async function isBlocked(
    store: AuthStore,
    dimension: string,
    rawKey: string,
    nowMs: number,
): Promise<boolean> {
    const doc = await store.getBlock(dimension, normalizeScopeKey(rawKey))
    return doc !== null && doc.lockedUntil > nowMs
}

/**
 * 记录一次失败并按阈值判定是否封禁。
 * 窗口内计数累加，达阈值设置 lockedUntil；窗口过期重置计数但保留未过期封禁。
 * 返回 true 表示本次失败触发了封禁。
 */
export async function recordFailure(
    store: AuthStore,
    config: AuthFunctionConfig,
    dimension: string,
    rawKey: string,
    nowMs: number,
): Promise<boolean> {
    const key = normalizeScopeKey(rawKey)
    const current = await store.getBlock(dimension, key)
    const isWithinWindow = current !== null && nowMs - current.windowStart < config.blockWindowSeconds * 1000
    const isStillLocked = current !== null && current.lockedUntil > nowMs
    const count = isWithinWindow ? current.count + 1 : 1
    const threshold = dimension === 'ip' ? config.maxIpFailures : config.maxUserFailures
    const shouldBlock = count >= threshold
    const next: BlockDoc = {
        dimension,
        key,
        count: shouldBlock ? 0 : count,
        windowStart: nowMs,
        lockedUntil: shouldBlock ? nowMs + config.blockDurationSeconds * 1000 : (isStillLocked ? current.lockedUntil : 0),
    }
    await store.putBlock(next)
    return shouldBlock
}

/** 登录成功后清除该账号的封禁计数；异常上抛，由调用方决定是否阻断 */
export async function clearUserBlocks(store: AuthStore, uid: string): Promise<void> {
    await store.clearBlocksByUid(normalizeScopeKey(uid))
}
