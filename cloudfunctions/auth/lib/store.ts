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
}

/** 生成 32 字节 sid（64 位十六进制），每次登录新建以防会话固定 */
export function generateSid(): string {
    return randomHex(32)
}

/** 内存存储：单元测试与本地联调用，进程重启即失效 */
export function createMemoryStore(): AuthStore {
    const sessions = new Map<string, SessionDoc>()
    const blocks = new Map<string, BlockDoc>()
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
    }
}
