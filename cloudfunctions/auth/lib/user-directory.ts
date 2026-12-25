/**
 * 用户与权限目录：基于 cms.users/roles/permissions 装配资料、角色与权限码。
 * 复用约定：数据经注入的 UserDirectoryStore 访问（适配 CloudBase PG RPC），便于纯逻辑单测。
 * 关键约束：admin 角色取权限字典全量，其余取角色内联 permissions；查询异常按安全默认降级并以 info 级 JSON 记录，不阻断登录。
 */
import { redactErrorText } from '@packages/fn'

/** 默认角色与管理员角色 key，需与 packages/database/seeds/0001_auth_seed.sql 保持一致 */
const ROLE_DEFAULT = 'user'
const ROLE_ADMIN = 'admin'

/** 云函数数据库中单用户记录：角色与可展示资料 */
export interface UserRecord {
    roleKey: string | null
    email: string
    nickname: string
    avatar: string
    /** 密码变更时间（毫秒时间戳），未设置时为 null */
    passwordChangedAt: number | null
}

/** 用户目录数据访问抽象：由 pg-directory 以 CloudBase PG RPC 实现，测试可注入假实现 */
export interface UserDirectoryStore {
    readUser(uid: string): Promise<UserRecord | null>
    listPermissionKeys(): Promise<unknown>
    readRolePermissions(roleKey: string): Promise<unknown>
    upsertUser(input: { uid: string; email: string; nickname: string; avatar: string }): Promise<void>
    markPasswordChanged(uid: string): Promise<number>
    /** 更新用户角色；用户或角色不存在返回 null */
    updateUserRole(uid: string, role: string): Promise<{ uid: string; roleKey: string } | null>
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
    /** 读取密码变更时间（毫秒）；查询异常上抛，由调用方 fail-closed 处理 */
    passwordChangedAt(uid: string): Promise<number | null>
    /** 标记密码已变更并返回新的变更时间（毫秒） */
    markPasswordChanged(uid: string): Promise<number>
    /** 更新用户角色；用户或角色不存在返回 null */
    updateUserRole(uid: string, role: string): Promise<{ uid: string; roleKey: string } | null>
}

/** 将异常归一化为可日志输出的脱敏摘要，供 CLS info 级采集 */
function summarizeError(error: unknown): string {
    return redactErrorText(error, 200)
}

/** 收窄为字符串数组：非数组返回空，非字符串元素被过滤 */
function toStringArray(value: unknown): string[] {
    if (!Array.isArray(value)) return []
    return value.filter((item): item is string => typeof item === 'string')
}

/** 将记录收窄为有效角色 key：缺失或空值回退默认角色 user */
function toRoleKey(record: UserRecord | null): string {
    const value = record?.roleKey
    return typeof value === 'string' && value.length > 0 ? value : ROLE_DEFAULT
}

/** 按 uid 解析权限码集合：admin 取权限字典全量，其余取角色内联 permissions；异常降级空权限 */
async function readPermissions(store: UserDirectoryStore, uid: string): Promise<string[]> {
    try {
        const roleKey = toRoleKey(await store.readUser(uid))
        if (roleKey === ROLE_ADMIN) {
            return toStringArray(await store.listPermissionKeys())
        }
        return toStringArray(await store.readRolePermissions(roleKey))
    } catch (error) {
        console.info(
            JSON.stringify({
                '[Auth]': 'permission_lookup_failed',
                uidPrefix: uid.slice(0, 8),
                reason: summarizeError(error),
            }),
        )
        return []
    }
}

/** 装配前端可见资料：昵称/头像优先取数据库记录，缺失时使用令牌核验缓存资料，角色来自 cms.users */
async function readProfile(
    store: UserDirectoryStore,
    lookup: CloudProfileLookup,
    uid: string,
): Promise<UserProfileInfo> {
    let record: UserRecord | null = null
    let role = ROLE_DEFAULT
    try {
        record = await store.readUser(uid)
        role = toRoleKey(record)
    } catch (error) {
        console.info(
            JSON.stringify({
                '[Auth]': 'role_resolve_failed',
                uidPrefix: uid.slice(0, 8),
                fallbackRole: ROLE_DEFAULT,
                reason: summarizeError(error),
            }),
        )
    }
    const cloud = await lookup(uid)
    const nickname = (record?.nickname ?? '').length > 0 ? (record?.nickname ?? '') : (cloud?.nickname ?? '')
    const avatar = (record?.avatar ?? '').length > 0 ? (record?.avatar ?? '') : (cloud?.avatar ?? '')
    return { nickname, avatar, role }
}

/** 登录成功时幂等建号/同步资料：失败仅告警不阻断登录 */
async function ensureUser(store: UserDirectoryStore, lookup: CloudProfileLookup, uid: string): Promise<void> {
    try {
        const cloud = await lookup(uid)
        await store.upsertUser({
            uid,
            email: cloud?.email ?? '',
            nickname: cloud?.nickname ?? '',
            avatar: cloud?.avatar ?? '',
        })
    } catch (error) {
        console.info(
            JSON.stringify({
                '[Auth]': 'ensure_user_failed',
                uidPrefix: uid.slice(0, 8),
                reason: summarizeError(error),
            }),
        )
    }
}

/** 读取密码变更时间：记录缺失或字段未设置返回 null，查询异常上抛 */
async function readPasswordChangedAt(store: UserDirectoryStore, uid: string): Promise<number | null> {
    const record = await store.readUser(uid)
    return record?.passwordChangedAt ?? null
}

/** 构造用户与权限目录 */
export function createUserDirectory(store: UserDirectoryStore, lookup: CloudProfileLookup): UserDirectory {
    return {
        profile: (uid) => readProfile(store, lookup, uid),
        permissions: (uid) => readPermissions(store, uid),
        ensureUser: (uid) => ensureUser(store, lookup, uid),
        passwordChangedAt: (uid) => readPasswordChangedAt(store, uid),
        markPasswordChanged: (uid) => store.markPasswordChanged(uid),
        updateUserRole: (uid, role) => store.updateUserRole(uid, role),
    }
}
