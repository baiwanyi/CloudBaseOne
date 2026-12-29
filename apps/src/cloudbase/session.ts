/**
 * 前端会话缓存：只保存展示所需的用户字段与权限 key。
 * 复用约定：登录与会话恢复写入本模块，菜单过滤和权限守卫统一从此处读取。
 * 关键约束：登录凭据由 CloudBase Auth SDK 持有，前端不缓存任何令牌或会话标识；退出登录时一并清空 Query 缓存，避免跨账号复用旧数据。
 */
import { queryClient } from '@apps/utils/query-client'

const USER_KEY = 'cloudbaseone_user'
const SAFE_FIELDS = ['uid', 'nickname', 'avatar', 'role', 'permissionKeys'] as const

export interface SessionUser {
    uid?: string
    nickname?: string
    avatar?: string
    role?: string
    permissionKeys?: string[]
}

const storage = (): Storage | null =>
    typeof sessionStorage !== 'undefined' ? sessionStorage : null

export function getUserInfo(): SessionUser | null {
    const raw = storage()?.getItem(USER_KEY)
    if (!raw) return null
    try {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
        const record = parsed as Record<string, unknown>
        const user: SessionUser = {}
        if (typeof record['uid'] === 'string') user.uid = record['uid']
        if (typeof record['nickname'] === 'string') user.nickname = record['nickname']
        if (typeof record['avatar'] === 'string') user.avatar = record['avatar']
        if (typeof record['role'] === 'string') user.role = record['role']
        if (Array.isArray(record['permissionKeys'])) {
            user.permissionKeys = record['permissionKeys'].filter((item): item is string => typeof item === 'string')
        }
        return user
    } catch {
        return null
    }
}

export function setUserInfo(user: Record<string, unknown>): void {
    const store = storage()
    if (!store) return
    const normalized: Record<string, unknown> = { ...user }
    if ('permissions' in user && !('permissionKeys' in user)) {
        normalized.permissionKeys = Array.isArray(user.permissions)
            ? user.permissions
            : []
    }
    const safe = Object.fromEntries(
        Object.entries(normalized).filter(([key]) =>
            (SAFE_FIELDS as readonly string[]).includes(key),
        ),
    )
    store.setItem(USER_KEY, JSON.stringify(safe))
}

export function getPermissionKeys(): string[] {
    const keys = getUserInfo()?.permissionKeys
    return Array.isArray(keys) ? keys : []
}

export function clearAuth(): void {
    storage()?.removeItem(USER_KEY)
    queryClient.clear()
}
