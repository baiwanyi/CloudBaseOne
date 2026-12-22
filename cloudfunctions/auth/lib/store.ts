/**
 * 会话与封禁存储：定义 auth_sessions / login_blocks 的读写接口，并提供内存实现供测试。
 * 复用约定：业务逻辑只依赖 AuthStore 接口，真实文档库适配在 doc-store.ts 注入，便于纯逻辑单测。
 * 关键约束：sid 作为会话主键；封禁键必须是规范化字符串；文档不存在返回 null，写失败上抛不静默。
 */
import { randomHex } from 'cloudfunctionone/runtime/middleware'

/** 会话文档：sid 为主键，滑动续期只改 expiresAt 与 lastSeenAt */
export interface SessionDoc {
    sid: string
    uid: string
    provider: string
    createdAt: number
    expiresAt: number
    lastSeenAt: number
    revoked: boolean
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

/** 刷新令牌文档：jti 为主键，tokenHash 为 sha256 摘要，明文仅存 HttpOnly Cookie */
export interface RefreshTokenDoc {
    jti: string
    uid: string
    tokenHash: string
    sessionId: string
    expiresAt: number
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
    readonly putBlock: (doc: BlockDoc) => Promise<void>
    readonly clearBlocksByUid: (uid: string) => Promise<void>
    readonly listRateWindows: (key: string) => Promise<readonly RateWindowDoc[]>
    readonly putRateWindow: (doc: RateWindowDoc) => Promise<void>
    readonly removeRateWindow: (id: string) => Promise<void>
    readonly getRevokedTicket: (fingerprint: string) => Promise<RevokedTicketDoc | null>
    readonly putRevokedTicket: (doc: RevokedTicketDoc) => Promise<void>
    readonly getLocalUser: (username: string) => Promise<LocalUserDoc | null>
    readonly putLocalUser: (doc: LocalUserDoc) => Promise<void>
    readonly getRefreshToken: (jti: string) => Promise<RefreshTokenDoc | null>
    readonly putRefreshToken: (doc: RefreshTokenDoc) => Promise<void>
    readonly listRefreshTokensByUid: (uid: string) => Promise<readonly RefreshTokenDoc[]>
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
        getBlock: async (dimension, key): Promise<BlockDoc | null> =>
            blocks.get(blockKey(dimension, key)) ?? null,
        putBlock: async (doc): Promise<void> => {
            blocks.set(blockKey(doc.dimension, doc.key), { ...doc })
        },
        clearBlocksByUid: async (uid): Promise<void> => {
            for (const [key, doc] of blocks) {
                if (doc.dimension === 'username' && doc.key === uid) blocks.delete(key)
            }
        },
        listRateWindows: async (key): Promise<readonly RateWindowDoc[]> =>
            Array.from(rateWindows.values()).filter((doc) => doc.key === key),
        putRateWindow: async (doc): Promise<void> => {
            rateWindows.set(doc.id, { ...doc })
        },
        removeRateWindow: async (id): Promise<void> => {
            rateWindows.delete(id)
        },
        getRevokedTicket: async (fingerprint): Promise<RevokedTicketDoc | null> =>
            revokedTickets.get(fingerprint) ?? null,
        putRevokedTicket: async (doc): Promise<void> => {
            revokedTickets.set(doc.fingerprint, { ...doc })
        },
        getLocalUser: async (username): Promise<LocalUserDoc | null> =>
            localUsers.get(username) ?? null,
        putLocalUser: async (doc): Promise<void> => {
            localUsers.set(doc.username, { ...doc })
        },
        getRefreshToken: async (jti): Promise<RefreshTokenDoc | null> =>
            refreshTokens.get(jti) ?? null,
        putRefreshToken: async (doc): Promise<void> => {
            refreshTokens.set(doc.jti, { ...doc })
        },
        listRefreshTokensByUid: async (uid): Promise<readonly RefreshTokenDoc[]> =>
            Array.from(refreshTokens.values()).filter((doc) => doc.uid === uid),
    }
}
