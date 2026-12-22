/**
 * 认证文档库适配：auth_sessions / login_blocks 两个集合的唯一数据访问面。
 * 复用约定：复用 sdk 的 DatabaseService 与 options store 同构的建表/重试/收窄范式。
 * 关键约束：sid 与规范化作用域键作为 _id；文档不存在返回 null；连接异常上抛不静默。
 */
import { CloudBaseApp, DatabaseService } from 'cloudsdkone'
import type { AuthFunctionConfig } from './config'
import type { AuthStore, BlockDoc, LocalUserDoc, RateWindowDoc, RefreshTokenDoc, RevokedTicketDoc, SessionDoc } from './store'

const COLLECTIONS = {
    sessions: 'auth_sessions',
    blocks: 'login_blocks',
    rateWindows: 'auth_rate_windows',
    revokedTickets: 'auth_revoked_tickets',
    localUsers: 'auth_local_users',
    refreshTokens: 'auth_refresh_tokens',
} as const

/** 判定集合已存在错误 */
function isTableExistsError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : ''
    return /table\s+exist|already\s+exist|已存在/iu.test(message)
}

/** 判定集合不存在错误 */
function isCollectionMissingError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : ''
    return /db or table not exist|collection.*not exist|table not exist/iu.test(message)
}

/** 判定文档不存在错误 */
function isNotFoundError(error: unknown): boolean {
    const message = error instanceof Error ? `${error.name} ${error.message}`.toUpperCase() : ''
    return message.includes('NOT FOUND') || message.includes('NOT_FOUND') || message.includes('DOCUMENT_NOT_EXIST')
}

/** 从原始文档收窄为 SessionDoc */
function toSession(raw: Record<string, unknown>): SessionDoc {
    const asString = (key: string): string => (typeof raw[key] === 'string' ? raw[key] as string : '')
    const asNumber = (key: string): number => (typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? raw[key] as number : 0)
    return {
        sid: asString('sid'),
        uid: asString('uid'),
        provider: asString('provider'),
        createdAt: asNumber('createdAt'),
        expiresAt: asNumber('expiresAt'),
        lastSeenAt: asNumber('lastSeenAt'),
        revoked: raw['revoked'] === true,
    }
}

/** 从原始文档收窄为 BlockDoc */
function toBlock(raw: Record<string, unknown>): BlockDoc {
    const asString = (key: string): string => (typeof raw[key] === 'string' ? raw[key] as string : '')
    const asNumber = (key: string): number => (typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? raw[key] as number : 0)
    return {
        dimension: asString('dimension'),
        key: asString('key'),
        count: asNumber('count'),
        windowStart: asNumber('windowStart'),
        lockedUntil: asNumber('lockedUntil'),
    }
}

/** 从原始文档收窄为 RateWindowDoc */
function toRateWindow(raw: Record<string, unknown>): RateWindowDoc {
    const asString = (key: string): string => (typeof raw[key] === 'string' ? raw[key] as string : '')
    const asNumber = (key: string): number => (typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? raw[key] as number : 0)
    return {
        id: asString('_id'),
        key: asString('key'),
        count: asNumber('count'),
        windowStart: asNumber('windowStart'),
        windowMs: asNumber('windowMs'),
    }
}

/** 从原始文档收窄为 RevokedTicketDoc */
function toRevokedTicket(raw: Record<string, unknown>): RevokedTicketDoc {
    const asString = (key: string): string => (typeof raw[key] === 'string' ? raw[key] as string : '')
    const asNumber = (key: string): number => (typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? raw[key] as number : 0)
    return {
        fingerprint: asString('fingerprint'),
        uid: asString('uid'),
        reason: asString('reason'),
        revokedAt: asNumber('revokedAt'),
    }
}

/** 从原始文档收窄为 LocalUserDoc */
function toLocalUser(raw: Record<string, unknown>): LocalUserDoc {
    const asString = (key: string): string => (typeof raw[key] === 'string' ? raw[key] as string : '')
    const asNumber = (key: string): number => (typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? raw[key] as number : 0)
    return {
        username: asString('username'),
        uid: asString('uid'),
        passwordHash: asString('passwordHash'),
        email: asString('email'),
        nickname: asString('nickname'),
        avatar: asString('avatar'),
        createdAt: asNumber('createdAt'),
        updatedAt: asNumber('updatedAt'),
    }
}

/** 从原始文档收窄为 RefreshTokenDoc */
function toRefreshToken(raw: Record<string, unknown>): RefreshTokenDoc {
    const asString = (key: string): string => (typeof raw[key] === 'string' ? raw[key] as string : '')
    const asNumber = (key: string): number => (typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? raw[key] as number : 0)
    return {
        jti: asString('_id'),
        uid: asString('uid'),
        tokenHash: asString('tokenHash'),
        sessionId: asString('sessionId'),
        expiresAt: asNumber('expiresAt'),
        revoked: raw['revoked'] === true,
    }
}

/** 构造真实文档库 AuthStore */
export function createDocStore(config: AuthFunctionConfig): AuthStore {
    let service: DatabaseService | null = null
    const db = (): DatabaseService => {
        if (service === null) {
            const app = CloudBaseApp.getInstance({
                env: config.envId,
                ...(config.region === null ? {} : { region: config.region }),
                ...(config.apiKey === null ? {} : { accessKey: config.apiKey }),
            })
            service = new DatabaseService(app)
        }
        return service
    }

    async function ensureCollection(name: string): Promise<void> {
        try {
            await db().createCollection(name)
        } catch (error) {
            if (!isTableExistsError(error)) throw error
        }
    }

    async function withCollection<T>(name: string, run: () => Promise<T>): Promise<T> {
        try {
            return await run()
        } catch (error) {
            if (!isCollectionMissingError(error)) throw error
            await ensureCollection(name)
            return run()
        }
    }

    /** 文档 ID 片段规范化：仅保留 [A-Za-z0-9_-]，其余字符替换为下划线 */
    const normalizeIdPart = (raw: string): string => raw.replace(/[^A-Za-z0-9_-]/g, '_')

    /** 封禁文档主键：维度前缀 + 规范化作用域键，总长不超过文档 ID 上限 128 */
    const blockId = (dimension: string, key: string): string => {
        const prefix = `${normalizeIdPart(dimension)}_`
        return `${prefix}${normalizeIdPart(key).slice(0, Math.max(0, 128 - prefix.length))}`
    }

    return {
        createSession: async (doc): Promise<void> => {
            await withCollection(COLLECTIONS.sessions, () =>
                db().collection(COLLECTIONS.sessions).add({ ...doc, _id: doc.sid }))
        },
        getSession: async (sid): Promise<SessionDoc | null> => {
            try {
                const result = await withCollection(COLLECTIONS.sessions, () =>
                    db().collection(COLLECTIONS.sessions).doc(sid).get())
                const raw = result.data[0]
                return raw === undefined ? null : toSession(raw)
            } catch (error) {
                if (isNotFoundError(error)) return null
                throw error
            }
        },
        touchSession: async (sid, expiresAt, now): Promise<void> => {
            await withCollection(COLLECTIONS.sessions, () =>
                db().collection(COLLECTIONS.sessions).doc(sid).update({
                    $set: { expiresAt, lastSeenAt: now },
                }))
        },
        revokeSession: async (sid): Promise<void> => {
            await withCollection(COLLECTIONS.sessions, () =>
                db().collection(COLLECTIONS.sessions).doc(sid).update({ $set: { revoked: true } }))
        },
        revokeByUid: async (uid): Promise<void> => {
            await withCollection(COLLECTIONS.sessions, () =>
                db().collection(COLLECTIONS.sessions).where({ uid }).update({ $set: { revoked: true } }))
        },
        getBlock: async (dimension, key): Promise<BlockDoc | null> => {
            try {
                const result = await withCollection(COLLECTIONS.blocks, () =>
                    db().collection(COLLECTIONS.blocks).doc(blockId(dimension, key)).get())
                const raw = result.data[0]
                return raw === undefined ? null : toBlock(raw)
            } catch (error) {
                if (isNotFoundError(error)) return null
                throw error
            }
        },
        putBlock: async (doc): Promise<void> => {
            const id = blockId(doc.dimension, doc.key)
            await withCollection(COLLECTIONS.blocks, async () => {
                try {
                    await db().collection(COLLECTIONS.blocks).doc(id).update({ $set: { ...doc } })
                } catch (error) {
                    if (!isNotFoundError(error)) throw error
                    await db().collection(COLLECTIONS.blocks).add({ ...doc, _id: id })
                }
            })
        },
        clearBlocksByUid: async (uid): Promise<void> => {
            await withCollection(COLLECTIONS.blocks, () =>
                db().collection(COLLECTIONS.blocks).where({ dimension: 'username', key: uid }).remove())
        },
        listRateWindows: async (key): Promise<readonly RateWindowDoc[]> => {
            const result = await withCollection(COLLECTIONS.rateWindows, () =>
                db().collection(COLLECTIONS.rateWindows).where({ key }).get())
            return result.data.map((raw) => toRateWindow(raw))
        },
        putRateWindow: async (doc): Promise<void> => {
            await withCollection(COLLECTIONS.rateWindows, async () => {
                try {
                    await db().collection(COLLECTIONS.rateWindows).doc(doc.id).update({
                        $set: { key: doc.key, count: doc.count, windowStart: doc.windowStart, windowMs: doc.windowMs },
                    })
                } catch (error) {
                    if (!isNotFoundError(error)) throw error
                    await db().collection(COLLECTIONS.rateWindows).add({ ...doc, _id: doc.id })
                }
            })
        },
        removeRateWindow: async (id): Promise<void> => {
            await withCollection(COLLECTIONS.rateWindows, () =>
                db().collection(COLLECTIONS.rateWindows).doc(id).remove())
        },
        getRevokedTicket: async (fingerprint): Promise<RevokedTicketDoc | null> => {
            try {
                const result = await withCollection(COLLECTIONS.revokedTickets, () =>
                    db().collection(COLLECTIONS.revokedTickets).doc(fingerprint).get())
                const raw = result.data[0]
                return raw === undefined ? null : toRevokedTicket(raw)
            } catch (error) {
                if (isNotFoundError(error)) return null
                throw error
            }
        },
        putRevokedTicket: async (doc): Promise<void> => {
            await withCollection(COLLECTIONS.revokedTickets, () =>
                db().collection(COLLECTIONS.revokedTickets).add({ ...doc, _id: doc.fingerprint }))
        },
        getLocalUser: async (username): Promise<LocalUserDoc | null> => {
            try {
                const result = await withCollection(COLLECTIONS.localUsers, () =>
                    db().collection(COLLECTIONS.localUsers).doc(username).get())
                const raw = result.data[0]
                return raw === undefined ? null : toLocalUser(raw)
            } catch (error) {
                if (isNotFoundError(error)) return null
                throw error
            }
        },
        putLocalUser: async (doc): Promise<void> => {
            await withCollection(COLLECTIONS.localUsers, async () => {
                try {
                    await db().collection(COLLECTIONS.localUsers).doc(doc.username).update({ $set: { ...doc } })
                } catch (error) {
                    if (!isNotFoundError(error)) throw error
                    await db().collection(COLLECTIONS.localUsers).add({ ...doc, _id: doc.username })
                }
            })
        },
        getRefreshToken: async (jti): Promise<RefreshTokenDoc | null> => {
            try {
                const result = await withCollection(COLLECTIONS.refreshTokens, () =>
                    db().collection(COLLECTIONS.refreshTokens).doc(jti).get())
                const raw = result.data[0]
                return raw === undefined ? null : toRefreshToken(raw)
            } catch (error) {
                if (isNotFoundError(error)) return null
                throw error
            }
        },
        putRefreshToken: async (doc): Promise<void> => {
            await withCollection(COLLECTIONS.refreshTokens, async () => {
                const payload = { ...doc, _id: doc.jti, _expireAt: new Date(doc.expiresAt) }
                try {
                    await db().collection(COLLECTIONS.refreshTokens).doc(doc.jti).update({ $set: payload })
                } catch (error) {
                    if (!isNotFoundError(error)) throw error
                    await db().collection(COLLECTIONS.refreshTokens).add(payload)
                }
            })
        },
        listRefreshTokensByUid: async (uid): Promise<readonly RefreshTokenDoc[]> => {
            const result = await withCollection(COLLECTIONS.refreshTokens, () =>
                db().collection(COLLECTIONS.refreshTokens).where({ uid }).get())
            return result.data.map((raw) => toRefreshToken(raw))
        },
    }
}
