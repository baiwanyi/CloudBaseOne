/**
 * 本地身份源：为无 CloudBase SDK 的场景提供用户名密码登录与 scrypt 凭证校验。
 * 复用约定：凭证校验纯逻辑不依赖存储，用户档案经注入的 AuthStore 读写，便于单测与云函数共用。
 * 关键约束：密码仅以 scrypt 自描述哈希落库、随机盐、恒时比较；用户名限 ASCII 白名单；用户不存在执行等代价假校验且与密码错误同返回 null 防枚举。
 */
import { randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import type { AuthStore, LocalUserDoc } from './store'
import type { ScryptOptions } from 'node:crypto'

/** 用户名白名单：字母数字及 . _ @ -，1-64 字符且不含连续点（避免文档 ID 路径穿越校验拒绝） */
const USERNAME_PATTERN = /^(?!.*\.\.)[A-Za-z0-9._@-]{1,64}$/u
/** scrypt 成本参数：N=2^15，随哈希自描述 */
const SCRYPT_N = 32768
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_KEY_LENGTH = 64
const SCRYPT_SALT_BYTES = 16
/** scrypt 内存上限：N=32768/r=8 约占 32MB，留足余量 */
const SCRYPT_MAX_MEM = 128 * 1024 * 1024
/** 密码输入长度上限：限制超长输入的处理开销 */
export const MAX_PASSWORD_LENGTH = 256
/** 本地用户密码最小长度 */
export const MIN_LOCAL_PASSWORD_LENGTH = 8
/** 用户不存在时的等代价假校验哈希：合法 scrypt 自描述格式且参数与真实哈希一致，不代表任何真实密码 */
const DUMMY_PASSWORD_HASH =
    'scrypt$32768$8$1$MReM4p6DSruaBhtV4o3ECA==$1UFPs3L9DJ1V43MavpEFehlWT1mcGOnmRnlnH0RuZ0wryEbGvv3y+olOWiive5/sf09sDVYAWgFA60KavR6DZA=='

/** 本地用户对外投影：不含密码哈希 */
export interface LocalUser {
    uid: string
    username: string
    email: string
    nickname: string
    avatar: string
}

/** 创建本地用户入参 */
export interface CreateLocalUserInput {
    username: string
    password: string
    email?: string
    nickname?: string
    avatar?: string
}

/** scrypt 的 Promise 包装，避免 promisify 重载类型失真 */
function scryptAsync(password: string, salt: Buffer, keyLength: number, options: ScryptOptions): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        scrypt(password, salt, keyLength, options, (err, derivedKey) => {
            if (err) reject(err)
            else resolve(derivedKey)
        })
    })
}

/** 校验用户名白名单，非法时抛错 */
export function assertUsername(username: string): string {
    if (!USERNAME_PATTERN.test(username)) {
        throw new Error('用户名仅允许字母、数字及 . _ @ -，长度 1-64')
    }
    return username
}

/** 生成 scrypt 自描述哈希：scrypt$N$r$p$saltB64$hashB64，每次随机盐 */
export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(SCRYPT_SALT_BYTES)
    const derived = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH, {
        N: SCRYPT_N,
        r: SCRYPT_R,
        p: SCRYPT_P,
        maxmem: SCRYPT_MAX_MEM,
    })
    return ['scrypt', SCRYPT_N, SCRYPT_R, SCRYPT_P, salt.toString('base64'), derived.toString('base64')].join('$')
}

/** 恒时校验密码；畸形哈希或异常参数一律 false（fail-closed），不抛错 */
export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
    if (password.length === 0 || password.length > MAX_PASSWORD_LENGTH) return false
    const parts = storedHash.split('$')
    if (parts.length !== 6 || parts[0] !== 'scrypt') return false
    const n = Number(parts[1])
    const r = Number(parts[2])
    const p = Number(parts[3])
    if (![n, r, p].every((value) => Number.isInteger(value) && value > 0)) return false
    let salt: Buffer
    let expected: Buffer
    try {
        salt = Buffer.from(parts[4], 'base64')
        expected = Buffer.from(parts[5], 'base64')
    } catch {
        return false
    }
    if (salt.length === 0 || expected.length === 0) return false
    try {
        const derived = await scryptAsync(password, salt, expected.length, { N: n, r, p, maxmem: SCRYPT_MAX_MEM })
        if (derived.length !== expected.length) return false
        return timingSafeEqual(derived, expected)
    } catch {
        return false
    }
}

/** 文档转对外投影：显式剔除 passwordHash */
function toPublicUser(doc: LocalUserDoc): LocalUser {
    return {
        uid: doc.uid,
        username: doc.username,
        email: doc.email,
        nickname: doc.nickname,
        avatar: doc.avatar,
    }
}

/** 校验用户名密码，成功返回用户投影；用户不存在时执行等代价假校验，与密码错误同返回 null 防枚举 */
export async function authenticateLocalUser(
    store: AuthStore,
    username: string,
    password: string,
): Promise<LocalUser | null> {
    const doc = await store.getLocalUser(username)
    if (doc === null) {
        // 等代价假校验：抹平用户不存在与密码错误的耗时差异，防止按响应时间枚举用户名；结果恒忽略
        await verifyPassword(password, DUMMY_PASSWORD_HASH)
        return null
    }
    if (!(await verifyPassword(password, doc.passwordHash))) return null
    return toPublicUser(doc)
}

/** 创建本地用户：用户名已存在时抛错，不静默覆盖既有密码；密码仅以哈希落库 */
export async function createLocalUser(store: AuthStore, input: CreateLocalUserInput): Promise<LocalUser> {
    const username = assertUsername(input.username)
    if (input.password.length < MIN_LOCAL_PASSWORD_LENGTH || input.password.length > MAX_PASSWORD_LENGTH) {
        throw new Error(`密码长度需为 ${MIN_LOCAL_PASSWORD_LENGTH}-${MAX_PASSWORD_LENGTH} 位`)
    }
    const now = Date.now()
    const doc: LocalUserDoc = {
        username,
        uid: randomUUID().replace(/-/gu, ''),
        passwordHash: await hashPassword(input.password),
        email: input.email?.trim() ?? '',
        nickname: input.nickname?.trim() || username,
        avatar: input.avatar?.trim() ?? '',
        createdAt: now,
        updatedAt: now,
    }
    await store.insertLocalUser(doc)
    return toPublicUser(doc)
}
