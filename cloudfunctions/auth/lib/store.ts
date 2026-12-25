/**
 * 会话与封禁存储：定义会话、封禁、限流、刷新令牌等文档的读写接口，并提供内存实现供测试。
 * 复用约定：业务逻辑只依赖 AuthStore 接口，真实文档库适配在 doc-store.ts 注入，便于纯逻辑单测。
 * 关键约束：原子消费与计数由条件更新保证，避免并发重放与低估；文档不存在返回 null，写失败上抛不静默。
 */
import { isEqualDigest, randomHex } from 'cloudfunctionone/runtime/middleware'

/** 会话文档：sid 为主键，滑动续期只改 expiresAt 与 lastSeenAt，absoluteExpiresAt 不可延长 */
export interface SessionDoc {
    sid: string
    uid: string
    provider: string
    createdAt: number
    expiresAt: number
    absoluteExpiresAt: number
    lastSeenAt: number
    revoked: boolean
    /** 建会话时从 cms.users 读取的密码变更时间（毫秒），用于改密强核验；未设置时为 null */
    passwordChangedAt: number | null
}

/** 封禁文档：dimension 取 ip 或 username，key 为规范化作用域 */
export interface BlockDoc {
    dimension: string
    key: string
    count: number
    windowStart: number
    lockedUntil: number
}

/** 限流窗口文档：key 为规范化维度键，id 为文档主键 */
export interface RateWindowDoc {
    id: string
    key: string
    count: number
    windowStart: number
    windowMs: number
}

/** 已撤销票据文档：fingerprint 为票据 sha256 摘要，不存明文 */
export interface RevokedTicketDoc {
    fingerprint: string
    uid: string
    reason: string
    revokedAt: number
}

/** 本地身份用户文档：passwordHash 为 scrypt 自描述哈希，明文永不落库 */
export interface LocalUserDoc {
    username: string
    uid: string
    passwordHash: string
    email: string
    nickname: string
    avatar: string
    createdAt: number
    updatedAt: number
}

/** 刷新令牌文档：jti 为主键，familyId 标识轮换家族，库内只存 sha256 摘要 */
export interface RefreshTokenDoc {
    jti: string
    uid: string
    tokenHash: string
    familyId: string
    sessionId: string
    expiresAt: number
    absoluteExpiresAt: number
    revoked: boolean
}

/** 会话与封禁存储接口 */
export interface AuthStore {
    readonly createSession: (doc: SessionDoc) => Promise<void>
    readonly getSession: (sid: string) => Promise<SessionDoc | null>
    readonly touchSession: (sid: string, expiresAt: number, now: number) => Promise<void>
    readonly revokeSession: (sid: string) => Promise<void>
    readonly revokeByUid: (uid: string) => Promise<void>
    readonly getBlock: (dimension: string, key: string) => Promise<BlockDoc | null>
    readonly consumeBlockFailure: (
        dimension: string,
        key: string,
        nowMs: number,
        windowSeconds: number,
        threshold: number,
        blockDurationSeconds: number,
    ) => Promise<boolean>
    /** 清除指定本地登录用户名作用域（已规范化键）的封禁文档 */
    readonly clearUsernameBlocks: (normalizedKey: string) => Promise<void>
    readonly listRateWindows: (key: string) => Promise<readonly RateWindowDoc[]>
    readonly consumeRateWindow: (key: string, windowMs: number, nowMs: number) => Promise<readonly RateWindowDoc[]>
    readonly getRevokedTicket: (fingerprint: string) => Promise<RevokedTicketDoc | null>
    readonly putRevokedTicket: (doc: RevokedTicketDoc) => Promise<void>
    readonly getLocalUser: (username: string) => Promise<LocalUserDoc | null>
    readonly putLocalUser: (doc: LocalUserDoc) => Promise<void>
    readonly insertLocalUser: (doc: LocalUserDoc) => Promise<void>
    readonly getRefreshToken: (jti: string) => Promise<RefreshTokenDoc | null>
    readonly putRefreshToken: (doc: RefreshTokenDoc) => Promise<void>
    readonly consumeRefreshToken: (jti: string, tokenHash: string, nowMs: number) => Promise<RefreshTokenDoc | null>
    readonly listRefreshTokensByUid: (uid: string) => Promise<readonly RefreshTokenDoc[]>
    readonly revokeRefreshTokensByUid: (uid: string) => Promise<void>
    readonly revokeRefreshTokensByFamily: (familyId: string) => Promise<void>
}

/** 生成 32 字节 sid（64 位十六进制），每次登录新建以防会话固定 */
export function generateSid(): string {
    return randomHex(32)
}

/** 内存存储：单元测试与本地联调用，进程重启即失效 */
export function createMemoryStore(): AuthStore {
    const sessions = new Map<string, SessionDoc>()
    const blocks = new Map<string, BlockDoc>()
    const rateWindows = new Map<string, RateWindowDoc>()
    const revokedTickets = new Map<string, RevokedTicketDoc>()
    const localUsers = new Map<string, LocalUserDoc>()
    const refreshTokens = new Map<string, RefreshTokenDoc>()
    const blockKey = (dimension: string, key: string): string => `${dimension}:${key}`

    return {
        createSession: async (doc): Promise<void> => {
            sessions.set(doc.sid, { ...doc })
        },
        getSession: async (sid): Promise<SessionDoc | null> => sessions.get(sid) ?? null,
        touchSession: async (sid, expiresAt, now): Promise<void> => {
            const current = sessions.get(sid)
            if (current !== undefined) {
                sessions.set(sid, { ...current, expiresAt, lastSeenAt: now })
            }
        },
        revokeSession: async (sid): Promise<void> => {
            sessions.delete(sid)
        },
        revokeByUid: async (uid): Promise<void> => {
            for (const [sid, doc] of sessions) {
                if (doc.uid === uid) sessions.delete(sid)
            }
        },
        getBlock: async (dimension, key): Promise<BlockDoc | null> => blocks.get(blockKey(dimension, key)) ?? null,
        consumeBlockFailure: async (
            dimension,
            key,
            nowMs,
            windowSeconds,
            threshold,
            blockDurationSeconds,
        ): Promise<boolean> => {
            const mapKey = blockKey(dimension, key)
            const current = blocks.get(mapKey) ?? null
            // 封禁期内不累计、不延长既有封禁时间，避免被持续请求无限续期
            if (current !== null && current.lockedUntil > nowMs) return true
            const isWithinWindow = current !== null && nowMs - current.windowStart < windowSeconds * 1000
            const count = isWithinWindow ? current.count + 1 : 1
            const shouldBlock = count >= threshold
            blocks.set(mapKey, {
                dimension,
                key,
                count: shouldBlock ? 0 : count,
                windowStart: nowMs,
                lockedUntil: shouldBlock ? nowMs + blockDurationSeconds * 1000 : 0,
            })
            return shouldBlock
        },
        clearUsernameBlocks: async (normalizedKey): Promise<void> => {
            for (const [key, doc] of blocks) {
                if (doc.dimension === 'username' && doc.key === normalizedKey) blocks.delete(key)
            }
        },
        listRateWindows: async (key): Promise<readonly RateWindowDoc[]> =>
            Array.from(rateWindows.values()).filter((doc) => doc.key === key),
        consumeRateWindow: async (key, windowMs, nowMs): Promise<readonly RateWindowDoc[]> => {
            const docs = Array.from(rateWindows.values()).filter((doc) => doc.key === key)
            const latest = docs.reduce<RateWindowDoc | null>(
                (current, doc) => (current === null || doc.windowStart > current.windowStart ? doc : current),
                null,
            )
            const isNewWindow = latest === null || nowMs - latest.windowStart >= windowMs
            if (isNewWindow) {
                for (const doc of docs) rateWindows.delete(doc.id)
                const created: RateWindowDoc = { id: key, key, count: 1, windowStart: nowMs, windowMs }
                rateWindows.set(key, created)
                return [created]
            }
            const updated: RateWindowDoc = { ...latest, count: latest.count + 1 }
            rateWindows.set(latest.id, updated)
            return docs.map((doc) => (doc.id === latest.id ? updated : doc))
        },
        getRevokedTicket: async (fingerprint): Promise<RevokedTicketDoc | null> =>
            revokedTickets.get(fingerprint) ?? null,
        putRevokedTicket: async (doc): Promise<void> => {
            revokedTickets.set(doc.fingerprint, { ...doc })
        },
        getLocalUser: async (username): Promise<LocalUserDoc | null> => localUsers.get(username) ?? null,
        putLocalUser: async (doc): Promise<void> => {
            localUsers.set(doc.username, { ...doc })
        },
        insertLocalUser: async (doc): Promise<void> => {
            if (localUsers.has(doc.username)) throw new Error('本地用户已存在')
            localUsers.set(doc.username, { ...doc })
        },
        getRefreshToken: async (jti): Promise<RefreshTokenDoc | null> => refreshTokens.get(jti) ?? null,
        putRefreshToken: async (doc): Promise<void> => {
            refreshTokens.set(doc.jti, { ...doc })
        },
        consumeRefreshToken: async (jti, tokenHash, nowMs): Promise<RefreshTokenDoc | null> => {
            const doc = refreshTokens.get(jti)
            if (doc === undefined || doc.revoked || doc.expiresAt <= nowMs || doc.absoluteExpiresAt <= nowMs)
                return null
            if (!isEqualDigest(doc.tokenHash, tokenHash)) return null
            refreshTokens.set(jti, { ...doc, revoked: true })
            return doc
        },
        listRefreshTokensByUid: async (uid): Promise<readonly RefreshTokenDoc[]> =>
            Array.from(refreshTokens.values()).filter((doc) => doc.uid === uid),
        revokeRefreshTokensByUid: async (uid): Promise<void> => {
            for (const [jti, doc] of refreshTokens) {
                if (doc.uid === uid && !doc.revoked) refreshTokens.set(jti, { ...doc, revoked: true })
            }
        },
        revokeRefreshTokensByFamily: async (familyId): Promise<void> => {
            for (const [jti, doc] of refreshTokens) {
                if (doc.familyId === familyId && !doc.revoked) refreshTokens.set(jti, { ...doc, revoked: true })
            }
        },
    }
}
