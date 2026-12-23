/**
 * 刷新令牌轮换：签发一次性 refresh token，借助条件更新原子消费并维持家族绝对寿命。
 * 复用约定：随机与摘要原语复用框架 crypto，令牌文档经注入的 AuthStore 读写，便于纯逻辑单测。
 * 关键约束：明文令牌仅在 HttpOnly Cookie 出现，库内只存 sha256 摘要；存储层恒时比较 + CAS 消费保证重放被拒；过期/家族超限一律拒绝。
 */
import { randomHex, sha256Hex } from 'cloudfunctionone/runtime/middleware'
import type { AuthStore, RefreshTokenDoc } from './store'

/** 刷新令牌默认有效期 30 天，与 CloudBase Refresh Token 有效期一致 */
export const REFRESH_TTL_SECONDS = 30 * 24 * 3600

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
    readonly familyId: string
    readonly absoluteExpiresAt: number
}

/** 签发刷新令牌：明文随机生成，库内只存摘要；轮换时传入原 familyId 与绝对到期时间 */
export async function issueRefreshToken(
    store: AuthStore,
    uid: string,
    sessionId: string,
    nowMs: number,
    ttlSeconds: number = REFRESH_TTL_SECONDS,
    familyId: string = randomHex(16),
    absoluteExpiresAt: number = nowMs + ttlSeconds * 1000,
): Promise<IssuedRefresh> {
    const jti = randomHex(16)
    const token = `${jti}.${randomHex(32)}`
    const doc: RefreshTokenDoc = {
        jti,
        uid,
        tokenHash: sha256Hex(token),
        familyId,
        sessionId,
        expiresAt: nowMs + ttlSeconds * 1000,
        absoluteExpiresAt,
        revoked: false,
    }
    await store.putRefreshToken(doc)
    return { jti, token, doc }
}

/** 提取刷新令牌中的 jti；格式非法返回 null */
export function refreshTokenJti(token: string): string | null {
    const separator = token.indexOf('.')
    return separator === 32 ? token.slice(0, separator) : null
}

/**
 * 原子校验并消费刷新令牌：以 jti 定位文档、恒时比较摘要，条件更新标记 revoked 成功才算消费。
 * 任一步失败返回 null：明文与摘要不一致、已撤销、已过期、家族超限、文档缺失或并发消费失败。
 */
export async function consumeRefreshToken(
    store: AuthStore,
    token: string,
    nowMs: number,
): Promise<RefreshContext | null> {
    const jti = refreshTokenJti(token)
    if (jti === null) return null
    const doc = await store.consumeRefreshToken(jti, sha256Hex(token), nowMs)
    if (doc === null) return null
    return {
        jti: doc.jti,
        uid: doc.uid,
        sessionId: doc.sessionId,
        familyId: doc.familyId,
        absoluteExpiresAt: doc.absoluteExpiresAt,
    }
}

/** 按 uid 批量吊销刷新令牌：改密/删用户时联动，保持与会话吊销同构 */
export async function revokeRefreshTokensByUid(store: AuthStore, uid: string): Promise<void> {
    await store.revokeRefreshTokensByUid(uid)
}
