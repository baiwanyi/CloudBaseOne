/**
 * 刷新令牌轮换：签发一次性 refresh token，校验时旧令牌立即失效并签发新对。
 * 复用约定：随机与摘要原语复用框架 crypto，令牌文档经注入的 AuthStore 读写，便于纯逻辑单测。
 * 关键约束：明文令牌仅在 HttpOnly Cookie 出现，库内只存 sha256 摘要；轮换原子性由 jti 状态保证，过期/撤销令牌一律拒绝。
 */
import { isEqualDigest, randomHex, sha256Hex } from 'cloudfunctionone/runtime/middleware'
import type { AuthStore, RefreshTokenDoc } from './store'

/** 刷新令牌默认有效期 7 天 */
export const REFRESH_TTL_SECONDS = 7 * 24 * 3600

/** 签发的刷新令牌对 */
export interface IssuedRefresh {
    readonly jti: string
    readonly token: string
    readonly doc: RefreshTokenDoc
}

/** 校验通过的刷新令牌上下文 */
export interface RefreshContext {
    readonly jti: string
    readonly uid: string
    readonly sessionId: string
}

/** 签发刷新令牌：明文随机生成，库内只存摘要 */
export async function issueRefreshToken(
    store: AuthStore,
    uid: string,
    sessionId: string,
    nowMs: number,
    ttlSeconds: number = REFRESH_TTL_SECONDS,
): Promise<IssuedRefresh> {
    const jti = randomHex(16)
    const token = `${jti}.${randomHex(32)}`
    const doc: RefreshTokenDoc = {
        jti,
        uid,
        tokenHash: sha256Hex(token),
        sessionId,
        expiresAt: nowMs + ttlSeconds * 1000,
        revoked: false,
    }
    await store.putRefreshToken(doc)
    return { jti, token, doc }
}

/**
 * 校验并消费刷新令牌：以 jti 定位文档、恒时比较摘要；校验通过立即标记 revoked 实现一次性轮换。
 * 任一步失败返回 null：明文与摘要不一致、已撤销、已过期、文档缺失。
 */
export async function consumeRefreshToken(
    store: AuthStore,
    token: string,
    nowMs: number,
): Promise<RefreshContext | null> {
    if (token.length === 0) return null
    const separator = token.indexOf('.')
    if (separator !== 32) return null
    const jti = token.slice(0, separator)
    const doc = await store.getRefreshToken(jti)
    if (doc === null || doc.revoked || doc.expiresAt <= nowMs) return null
    if (!isEqualDigest(doc.tokenHash, sha256Hex(token))) return null
    await store.putRefreshToken({ ...doc, revoked: true })
    return { jti: doc.jti, uid: doc.uid, sessionId: doc.sessionId }
}

/** 按 uid 批量吊销刷新令牌：改密/删用户时联动，保持与会话吊销同构 */
export async function revokeRefreshTokensByUid(store: AuthStore, uid: string): Promise<void> {
    const docs = await store.listRefreshTokensByUid(uid)
    for (const doc of docs) {
        if (!doc.revoked) await store.putRefreshToken({ ...doc, revoked: true })
    }
}
