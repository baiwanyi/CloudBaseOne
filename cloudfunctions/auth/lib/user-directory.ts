/**
 * 用户与权限目录：基于 cms.users/roles/permissions 装配资料、角色与权限码。
 * 复用约定：查询经注入的 UserDirectoryQuery 执行，连接实现由 pg-directory 提供，便于纯逻辑单测。
 * 关键约束：admin 角色取权限字典全量，其余取角色内联 permissions；查询异常按安全默认降级并记录日志，不阻断登录。
 */

/** 默认角色与管理员角色 key，需与 database/seeds/0001_auth_seed.sql 保持一致 */
const ROLE_DEFAULT = 'user'
const ROLE_ADMIN = 'admin'

/** 登录建号 upsert：已存在时仅用非空资料增量更新，不覆盖既有昵称与角色 */
const UPSERT_USER_SQL = `
INSERT INTO cms.users (uid, email, nickname, avatar)
VALUES ($1, $2, CASE WHEN $3 <> '' THEN $3 ELSE '用户' || substring($1 FOR 6) END, $4)
ON CONFLICT (uid) DO UPDATE SET
  email = CASE WHEN $2 <> '' THEN $2 ELSE cms.users.email END,
  nickname = CASE WHEN $3 <> '' THEN $3 ELSE cms.users.nickname END,
  avatar = CASE WHEN $4 <> '' THEN $4 ELSE cms.users.avatar END,
  updated_at = NOW()
`.trim()

/** 数据库查询抽象：与 cloudbaseone/sdk/pg 的 PgSdk 结构兼容，测试可注入假实现 */
export interface UserDirectoryQuery {
    queryOne(text: string, params?: readonly unknown[]): Promise<Record<string, unknown> | null>
    query(text: string, params?: readonly unknown[]): Promise<{ rows: ReadonlyArray<Record<string, unknown>> }>
}

/** 管理面用户资料查询结果（可选字段，缺省视为空） */
export interface CloudProfile {
    email?: string
    nickname?: string
    avatar?: string
}

/** 资料查询：由调用方注入，失败返回 null 不阻断 */
export type CloudProfileLookup = (uid: string) => Promise<CloudProfile | null>

/** 前端可见的身份摘要 */
export interface UserProfileInfo {
    nickname: string
    avatar: string
    role: string
}

/** 用户与权限目录 */
export interface UserDirectory {
    profile(uid: string): Promise<UserProfileInfo>
    permissions(uid: string): Promise<string[]>
    ensureUser(uid: string): Promise<void>
}

/** 将异常归一化为可日志输出的摘要 */
function summarizeError(error: unknown): string {
    return error instanceof Error ? error.message : String(error)
}

/** 收窄为字符串数组：非数组返回空，非字符串元素被过滤 */
function toStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return []
    return value.filter((item): item is string => typeof item === 'string')
}

/** 按 uid 解析角色 key：查不到或查询失败降级为默认角色 user */
async function readRoleKey(query: UserDirectoryQuery, uid: string): Promise<string> {
    try {
        const row = await query.queryOne('SELECT role_key FROM cms.users WHERE uid = $1', [uid])
        const value = row?.['role_key']
        return typeof value === 'string' && value.length > 0 ? value : ROLE_DEFAULT
    } catch (error) {
        console.warn(`[Auth] 用户 ${uid.slice(0, 8)} 解析角色失败，降级 ${ROLE_DEFAULT}: ${summarizeError(error)}`)
        return ROLE_DEFAULT
    }
}

/** 按 uid 解析权限码集合：admin 取权限字典全量，其余取角色内联 permissions */
async function readPermissions(query: UserDirectoryQuery, uid: string): Promise<string[]> {
    try {
        const roleKey = await readRoleKey(query, uid)
        if (roleKey === ROLE_ADMIN) {
            const result = await query.query('SELECT key FROM cms.permissions', [])
            return result.rows
                .map((row) => row['key'])
                .filter((key): key is string => typeof key === 'string')
        }
        const row = await query.queryOne('SELECT permissions FROM cms.roles WHERE key = $1', [roleKey])
        return toStringArray(row?.['permissions'])
    } catch (error) {
        console.warn(`[Auth] 用户 ${uid.slice(0, 8)} 查询权限集合失败，降级空权限: ${summarizeError(error)}`)
        return []
    }
}

/** 装配前端可见资料：头像/昵称来自 CloudBase 资料，角色来自 cms.users */
async function readProfile(
    query: UserDirectoryQuery,
    lookup: CloudProfileLookup,
    uid: string,
): Promise<UserProfileInfo> {
    const role = await readRoleKey(query, uid)
    const cloud = await lookup(uid)
    return {
        nickname: cloud?.nickname ?? '',
        avatar: cloud?.avatar ?? '',
        role,
    }
}

/** 登录成功时幂等建号/同步资料：失败仅告警不阻断登录 */
async function ensureUser(
    query: UserDirectoryQuery,
    lookup: CloudProfileLookup,
    uid: string,
): Promise<void> {
    try {
        const cloud = await lookup(uid)
        await query.query(UPSERT_USER_SQL, [uid, cloud?.email ?? '', cloud?.nickname ?? '', cloud?.avatar ?? ''])
    } catch (error) {
        console.warn(`[Auth] 用户 ${uid.slice(0, 8)} 建号/同步资料失败（已忽略）: ${summarizeError(error)}`)
    }
}

/** 构造用户与权限目录 */
export function createUserDirectory(query: UserDirectoryQuery, lookup: CloudProfileLookup): UserDirectory {
    return {
        profile: (uid) => readProfile(query, lookup, uid),
        permissions: (uid) => readPermissions(query, uid),
        ensureUser: (uid) => ensureUser(query, lookup, uid),
    }
}
