/**
 * 登录封禁：按 IP 与本地登录用户名双维度原子计数，达阈值临时封禁。
 * 复用约定：计数与封禁状态经 AuthStore 的条件更新完成，配置阈值由 AuthFunctionConfig 注入。
 * 关键约束：作用域键经摘要映射到 [A-Za-z0-9_-] 避免主键非法与碰撞；系统异常不静默吞。
 */
import { sha256Hex } from 'cloudfunctionone/runtime/middleware'
import type { AuthFunctionConfig } from './config'
import type { AuthStore } from './store'

/** 规范化作用域键：无损摘要映射，避免字符集替换引起不同作用域碰撞且满足文档 ID 白名单 */
export function normalizeScopeKey(raw: string): string {
    return sha256Hex(raw).slice(0, 64)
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

/** 原子记录一次失败并按阈值判定是否封禁；返回 true 表示本次失败触发了封禁 */
export async function recordFailure(
    store: AuthStore,
    config: AuthFunctionConfig,
    dimension: string,
    rawKey: string,
    nowMs: number,
): Promise<boolean> {
    const threshold = dimension === 'ip' ? config.maxIpFailures : config.maxUserFailures
    return store.consumeBlockFailure(
        dimension,
        normalizeScopeKey(rawKey),
        nowMs,
        config.blockWindowSeconds,
        threshold,
        config.blockDurationSeconds,
    )
}

/** 本地登录成功后按登录名清除账号维度失败计数；异常上抛，由调用方决定是否阻断 */
export async function clearUsernameBlocks(store: AuthStore, rawKey: string): Promise<void> {
    await store.clearUsernameBlocks(normalizeScopeKey(rawKey))
}
