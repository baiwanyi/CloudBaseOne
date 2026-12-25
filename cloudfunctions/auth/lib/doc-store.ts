/**
 * 认证文档库适配：auth_sessions / login_blocks 等集合的唯一数据访问面。
 * 复用约定：复用 sdk 的 DatabaseService 与 options store 同构的建表/重试/收窄范式。
 * 关键约束：sid 与规范化作用域键作为 _id；原子消费与计数通过条件更新 CAS 保证；写入 _expireAt 由 TTL 自动清理；SDK 显式使用 GATEWAY 接入模式。
 */
import { isEqualDigest } from 'cloudfunctionone/runtime/middleware'
import { CloudBaseApp, DatabaseService } from 'cloudsdkone'
import type { AuthFunctionConfig } from './config'
import type {
    AuthStore,
    BlockDoc,
    LocalUserDoc,
    RateWindowDoc,
    RefreshTokenDoc,
    RevokedTicketDoc,
    SessionDoc,
} from './store'

const COLLECTIONS = {
    sessions: 'auth_sessions',
    blocks: 'login_blocks',
    rateWindows: 'auth_rate_windows',
    revokedTickets: 'auth_revoked_tickets',
    localUsers: 'auth_local_users',
    refreshTokens: 'auth_refresh_tokens',
} as const

/** 过期文档的宽限保留时长：便于审计，同时防止集合无限增长 */
const EXPIRED_GRACE_MS = 24 * 3600 * 1000
/** CAS 冲突重试上限 */
const CAS_MAX_ATTEMPTS = 4

/** 判定集合已存在错误 */
function isTableExistsError(error: unknown): boolean {
    const message = error instanceof Error ? error.message : ''
    return /table\s+exist|already\s+exist|已存在/iu.test(message)
}

/** 判定集合不存在错误：生产环境 CloudBaseSdkError 会泛化 message，须同时识别 code */
function isCollectionMissingError(error: unknown): boolean {
    const code = typeof error === 'object' && error !== null ? Reflect.get(error, 'code') : undefined
    const codeText = typeof code === 'string' ? code.toUpperCase() : ''
    const message = error instanceof Error ? error.message : ''
    return (
        codeText.includes('COLLECTION_NOT_EXIST') ||
        codeText.includes('TABLE_NOT_EXIST') ||
        /db or table not exist|collection.*not exist|table not exist/iu.test(message)
    )
}

/** 判定文档不存在错误：生产环境 CloudBaseSdkError 会泛化 message，须同时识别 code */
function isNotFoundError(error: unknown): boolean {
    const code = typeof error === 'object' && error !== null ? Reflect.get(error, 'code') : undefined
    const codeText = typeof code === 'string' ? code.toUpperCase() : ''
    const message = error instanceof Error ? `${error.name} ${error.message}`.toUpperCase() : ''
    return (
        codeText.includes('DOCUMENT_NOT_FOUND') ||
        codeText.includes('NOT_FOUND') ||
        message.includes('NOT FOUND') ||
        message.includes('NOT_FOUND') ||
        message.includes('DOCUMENT_NOT_EXIST')
    )
}

/** 从原始文档收窄为 SessionDoc */
function toSession(raw: Record<string, unknown>): SessionDoc {
    const asString = (key: string): string => (typeof raw[key] === 'string' ? (raw[key] as string) : '')
    const asNumber = (key: string): number =>
        typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? (raw[key] as number) : 0
    return {
        sid: asString('sid'),
        uid: asString('uid'),
        provider: asString('provider'),
        createdAt: asNumber('createdAt'),
        expiresAt: asNumber('expiresAt'),
        absoluteExpiresAt: asNumber('absoluteExpiresAt'),
        lastSeenAt: asNumber('lastSeenAt'),
        revoked: raw['revoked'] === true,
        passwordChangedAt:
            typeof raw['passwordChangedAt'] === 'number' && Number.isFinite(raw['passwordChangedAt'])
                ? raw['passwordChangedAt']
                : null,
    }
}

/** 从原始文档收窄为 BlockDoc */
function toBlock(raw: Record<string, unknown>): BlockDoc {
    const asString = (key: string): string => (typeof raw[key] === 'string' ? (raw[key] as string) : '')
    const asNumber = (key: string): number =>
        typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? (raw[key] as number) : 0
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
    const asString = (key: string): string => (typeof raw[key] === 'string' ? (raw[key] as string) : '')
    const asNumber = (key: string): number =>
        typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? (raw[key] as number) : 0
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
    const asString = (key: string): string => (typeof raw[key] === 'string' ? (raw[key] as string) : '')
    const asNumber = (key: string): number =>
        typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? (raw[key] as number) : 0
    return {
        fingerprint: asString('fingerprint'),
        uid: asString('uid'),
        reason: asString('reason'),
        revokedAt: asNumber('revokedAt'),
    }
}

/** 从原始文档收窄为 LocalUserDoc */
function toLocalUser(raw: Record<string, unknown>): LocalUserDoc {
    const asString = (key: string): string => (typeof raw[key] === 'string' ? (raw[key] as string) : '')
    const asNumber = (key: string): number =>
        typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? (raw[key] as number) : 0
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
    const asString = (key: string): string => (typeof raw[key] === 'string' ? (raw[key] as string) : '')
    const asNumber = (key: string): number =>
        typeof raw[key] === 'number' && Number.isFinite(raw[key]) ? (raw[key] as number) : 0
    return {
        jti: asString('_id'),
        uid: asString('uid'),
        tokenHash: asString('tokenHash'),
        familyId: asString('familyId'),
        sessionId: asString('sessionId'),
        expiresAt: asNumber('expiresAt'),
        absoluteExpiresAt: asNumber('absoluteExpiresAt'),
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
                endPointMode: 'GATEWAY',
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

    /** 条件更新：仅当 _id 与期望字段全部匹配时写入，返回是否命中一条 */
    async function casUpdate(
        name: string,
        id: string,
        expected: Record<string, unknown>,
        set: Record<string, unknown>,
    ): Promise<boolean> {
        const filter = { _id: id, ...expected }
        const result = await withCollection(name, () => db().collection(name).where(filter).update({ $set: set }))
        return result.updated === 1
    }

    /** 读取单文档：不存在返回 null，其余异常上抛 */
    async function getDoc(name: string, id: string): Promise<Record<string, unknown> | null> {
        try {
            const result = await withCollection(name, () => db().collection(name).doc(id).get())
            return result.data[0] ?? null
        } catch (error) {
            if (isNotFoundError(error)) return null
            throw error
        }
    }

    /** 封禁文档主键：维度前缀 + 无损摘要，仅含 [A-Za-z0-9_-] 且总长不超过 128 */
    const blockId = (dimension: string, key: string): string => {
        const prefix = `${dimension.replace(/[^A-Za-z0-9_-]/g, '_')}_`
        return `${prefix}${key}`
    }

    return {
        createSession: async (doc): Promise<void> => {
            await withCollection(COLLECTIONS.sessions, () =>
                db()
                    .collection(COLLECTIONS.sessions)
                    .add({
                        ...doc,
                        _id: doc.sid,
                        _expireAt: new Date(doc.expiresAt + EXPIRED_GRACE_MS),
                    }),
            )
        },
        getSession: async (sid): Promise<SessionDoc | null> => {
            const raw = await getDoc(COLLECTIONS.sessions, sid)
            return raw === null ? null : toSession(raw)
        },
        touchSession: async (sid, expiresAt, now): Promise<void> => {
            await withCollection(COLLECTIONS.sessions, () =>
                db()
                    .collection(COLLECTIONS.sessions)
                    .doc(sid)
                    .update({
                        $set: { expiresAt, lastSeenAt: now, _expireAt: new Date(expiresAt + EXPIRED_GRACE_MS) },
                    }),
            )
        },
        revokeSession: async (sid): Promise<void> => {
            await withCollection(COLLECTIONS.sessions, () =>
                db()
                    .collection(COLLECTIONS.sessions)
                    .doc(sid)
                    .update({ $set: { revoked: true } }),
            )
        },
        revokeByUid: async (uid): Promise<void> => {
            await withCollection(COLLECTIONS.sessions, () =>
                db()
                    .collection(COLLECTIONS.sessions)
                    .where({ uid })
                    .update({ $set: { revoked: true } }),
            )
        },
        getBlock: async (dimension, key): Promise<BlockDoc | null> => {
            const raw = await getDoc(COLLECTIONS.blocks, blockId(dimension, key))
            return raw === null ? null : toBlock(raw)
        },
        consumeBlockFailure: async (
            dimension,
            key,
            nowMs,
            windowSeconds,
            threshold,
            blockDurationSeconds,
        ): Promise<boolean> => {
            let lastError: unknown = null
            for (let attempt = 0; attempt < CAS_MAX_ATTEMPTS; attempt++) {
                const id = blockId(dimension, key)
                const raw = await getDoc(COLLECTIONS.blocks, id)
                const current = raw === null ? null : toBlock(raw)
                // 封禁期内不累计、不延长既有封禁时间，避免被持续请求无限续期
                if (current !== null && current.lockedUntil > nowMs) return true
                const isWithinWindow = current !== null && nowMs - current.windowStart < windowSeconds * 1000
                const count = isWithinWindow ? current.count + 1 : 1
                const shouldBlock = count >= threshold
                const lockedUntil = shouldBlock ? nowMs + blockDurationSeconds * 1000 : 0
                const next: BlockDoc = {
                    dimension,
                    key,
                    count: shouldBlock ? 0 : count,
                    windowStart: nowMs,
                    lockedUntil,
                }
                const expireAt = Math.max(lockedUntil, nowMs + windowSeconds * 1000) + EXPIRED_GRACE_MS
                try {
                    if (current === null) {
                        await withCollection(COLLECTIONS.blocks, () =>
                            db()
                                .collection(COLLECTIONS.blocks)
                                .add({ ...next, _id: id, _expireAt: new Date(expireAt) }),
                        )
                        return shouldBlock
                    }
                    const isUpdated = await casUpdate(
                        COLLECTIONS.blocks,
                        id,
                        {
                            count: current.count,
                            windowStart: current.windowStart,
                            lockedUntil: current.lockedUntil,
                        },
                        {
                            dimension: next.dimension,
                            key: next.key,
                            count: next.count,
                            windowStart: next.windowStart,
                            lockedUntil: next.lockedUntil,
                        },
                    )
                    if (isUpdated) return shouldBlock
                } catch (error) {
                    lastError = error
                    continue
                }
            }
            throw lastError instanceof Error ? lastError : new Error('封禁计数并发冲突，请稍后重试')
        },
        clearUsernameBlocks: async (normalizedKey): Promise<void> => {
            await withCollection(COLLECTIONS.blocks, () =>
                db().collection(COLLECTIONS.blocks).where({ dimension: 'username', key: normalizedKey }).remove(),
            )
        },
        listRateWindows: async (key): Promise<readonly RateWindowDoc[]> => {
            const result = await withCollection(COLLECTIONS.rateWindows, () =>
                db().collection(COLLECTIONS.rateWindows).where({ key }).get(),
            )
            return result.data.map((raw) => toRateWindow(raw))
        },
        consumeRateWindow: async (key, windowMs, nowMs): Promise<readonly RateWindowDoc[]> => {
            let lastError: unknown = null
            for (let attempt = 0; attempt < CAS_MAX_ATTEMPTS; attempt++) {
                const docs = await (async (): Promise<readonly RateWindowDoc[]> => {
                    const result = await withCollection(COLLECTIONS.rateWindows, () =>
                        db().collection(COLLECTIONS.rateWindows).where({ key }).get(),
                    )
                    return result.data.map((raw) => toRateWindow(raw))
                })()
                const latest = docs.reduce<RateWindowDoc | null>(
                    (current, doc) => (current === null || doc.windowStart > current.windowStart ? doc : current),
                    null,
                )
                const isNewWindow = latest === null || nowMs - latest.windowStart >= windowMs
                if (isNewWindow) {
                    for (const doc of docs) {
                        await withCollection(COLLECTIONS.rateWindows, () =>
                            db().collection(COLLECTIONS.rateWindows).doc(doc.id).remove(),
                        )
                    }
                    const payload = {
                        _id: key,
                        key,
                        count: 1,
                        windowStart: nowMs,
                        windowMs,
                        _expireAt: new Date(nowMs + windowMs + 60_000),
                    }
                    try {
                        await withCollection(COLLECTIONS.rateWindows, () =>
                            db().collection(COLLECTIONS.rateWindows).add(payload),
                        )
                        return [{ id: key, key, count: 1, windowStart: nowMs, windowMs }]
                    } catch (error) {
                        lastError = error
                        continue
                    }
                }
                const updatedCount = latest.count + 1
                const isUpdated = await casUpdate(
                    COLLECTIONS.rateWindows,
                    latest.id,
                    { count: latest.count, windowStart: latest.windowStart },
                    { count: updatedCount, windowStart: latest.windowStart, windowMs },
                )
                if (isUpdated) return docs.map((doc) => (doc.id === latest.id ? { ...doc, count: updatedCount } : doc))
            }
            throw lastError instanceof Error ? lastError : new Error('限流计数并发冲突，请稍后重试')
        },
        getRevokedTicket: async (fingerprint): Promise<RevokedTicketDoc | null> => {
            const raw = await getDoc(COLLECTIONS.revokedTickets, fingerprint)
            return raw === null ? null : toRevokedTicket(raw)
        },
        putRevokedTicket: async (doc): Promise<void> => {
            // set 为 upsert：同一票据重复登出保持幂等，不因固定主键 add 冲突抛错
            await withCollection(COLLECTIONS.revokedTickets, () =>
                db()
                    .collection(COLLECTIONS.revokedTickets)
                    .doc(doc.fingerprint)
                    .set({
                        ...doc,
                        _expireAt: new Date(doc.revokedAt + EXPIRED_GRACE_MS),
                    }),
            )
        },
        getLocalUser: async (username): Promise<LocalUserDoc | null> => {
            const raw = await getDoc(COLLECTIONS.localUsers, username)
            return raw === null ? null : toLocalUser(raw)
        },
        putLocalUser: async (doc): Promise<void> => {
            await withCollection(COLLECTIONS.localUsers, () =>
                db()
                    .collection(COLLECTIONS.localUsers)
                    .doc(doc.username)
                    .set({ ...doc }),
            )
        },
        insertLocalUser: async (doc): Promise<void> => {
            await withCollection(COLLECTIONS.localUsers, () =>
                db()
                    .collection(COLLECTIONS.localUsers)
                    .add({ ...doc, _id: doc.username }),
            )
        },
        getRefreshToken: async (jti): Promise<RefreshTokenDoc | null> => {
            const raw = await getDoc(COLLECTIONS.refreshTokens, jti)
            return raw === null ? null : toRefreshToken(raw)
        },
        putRefreshToken: async (doc): Promise<void> => {
            const payload = { ...doc, _expireAt: new Date(doc.expiresAt + 60_000) }
            await withCollection(COLLECTIONS.refreshTokens, () =>
                db().collection(COLLECTIONS.refreshTokens).doc(doc.jti).set(payload),
            )
        },
        consumeRefreshToken: async (jti, tokenHash, nowMs): Promise<RefreshTokenDoc | null> => {
            const raw = await getDoc(COLLECTIONS.refreshTokens, jti)
            if (raw === null) return null
            const doc = toRefreshToken(raw)
            if (
                doc.revoked ||
                doc.expiresAt <= nowMs ||
                doc.absoluteExpiresAt <= nowMs ||
                !isEqualDigest(doc.tokenHash, tokenHash)
            ) {
                return null
            }
            const isUpdated = await casUpdate(
                COLLECTIONS.refreshTokens,
                jti,
                { revoked: false, tokenHash: doc.tokenHash },
                { revoked: true },
            )
            return isUpdated ? doc : null
        },
        listRefreshTokensByUid: async (uid): Promise<readonly RefreshTokenDoc[]> => {
            const result = await withCollection(COLLECTIONS.refreshTokens, () =>
                db().collection(COLLECTIONS.refreshTokens).where({ uid }).get(),
            )
            return result.data.map((raw) => toRefreshToken(raw))
        },
        revokeRefreshTokensByUid: async (uid): Promise<void> => {
            await withCollection(COLLECTIONS.refreshTokens, () =>
                db()
                    .collection(COLLECTIONS.refreshTokens)
                    .where({ uid, revoked: false })
                    .update({ $set: { revoked: true } }),
            )
        },
        revokeRefreshTokensByFamily: async (familyId): Promise<void> => {
            await withCollection(COLLECTIONS.refreshTokens, () =>
                db()
                    .collection(COLLECTIONS.refreshTokens)
                    .where({ familyId, revoked: false })
                    .update({ $set: { revoked: true } }),
            )
        },
    }
}
