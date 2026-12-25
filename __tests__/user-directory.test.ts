/**
 * 用户与权限目录测试：覆盖角色解析、admin 全量权限、普通角色权限、资料装配与建号幂等。
 * 复用约定：用可编程假存储与假资料查询注入，不连 PostgreSQL 与 CloudBase。
 * 关键约束：查询异常必须降级（权限空、角色 user）而非放行；建号失败不得阻断登录。
 */
import { describe, expect, it, vi } from 'vitest'
import {
    createUserDirectory,
    type CloudProfile,
    type UserDirectoryStore,
    type UserRecord,
} from '../cloudfunctions/auth/lib/user-directory'

/** 假存储：返回预设记录并记录调用 */
function createFakeStore(
    options: {
        readonly record?: UserRecord | null
        readonly permissionKeys?: unknown
        readonly rolePermissions?: unknown
        readonly throwOnReadUser?: boolean
        readonly throwOnPermissions?: boolean
        readonly throwOnUpsert?: boolean
    } = {},
): {
    store: UserDirectoryStore
    calls: Array<{ op: string; value?: unknown }>
} {
    const calls: Array<{ op: string; value?: unknown }> = []
    return {
        calls,
        store: {
            readUser: async (): Promise<UserRecord | null> => {
                calls.push({ op: 'readUser' })
                if (options.throwOnReadUser === true) throw new Error('db down')
                return options.record ?? null
            },
            listPermissionKeys: async (): Promise<unknown> => {
                calls.push({ op: 'listPermissionKeys' })
                if (options.throwOnPermissions === true) throw new Error('db down')
                return options.permissionKeys ?? []
            },
            readRolePermissions: async (roleKey): Promise<unknown> => {
                calls.push({ op: 'readRolePermissions', value: roleKey })
                if (options.throwOnPermissions === true) throw new Error('db down')
                return options.rolePermissions ?? []
            },
            upsertUser: async (input): Promise<void> => {
                calls.push({ op: 'upsertUser', value: input })
                if (options.throwOnUpsert === true) throw new Error('db down')
            },
            markPasswordChanged: async (uid): Promise<number> => {
                calls.push({ op: 'markPasswordChanged', value: uid })
                return 1_800_000_000_000
            },
            updateUserRole: async (uid, role): Promise<{ uid: string; roleKey: string } | null> => {
                calls.push({ op: 'updateUserRole', value: { uid, role } })
                return { uid, roleKey: role }
            },
        },
    }
}

/** 默认记录 */
function makeRecord(overrides: Partial<UserRecord> = {}): UserRecord {
    return {
        roleKey: 'user',
        email: 'a@b.com',
        nickname: '张三',
        avatar: 'https://x/a.png',
        passwordChangedAt: null,
        ...overrides,
    }
}

/** 假资料查询 */
function profileLookup(
    profile: CloudProfile | null = { email: 'a@b.com', nickname: '张三', avatar: 'https://x/a.png' },
): () => Promise<CloudProfile | null> {
    return async (): Promise<CloudProfile | null> => profile
}

describe('permissions', () => {
    it('admin 角色返回权限字典全量 key', async () => {
        const { store, calls } = createFakeStore({
            record: makeRecord({ roleKey: 'admin' }),
            permissionKeys: ['options:read', 'options:update'],
        })
        const directory = createUserDirectory(store, profileLookup())
        const keys = await directory.permissions('u1')
        expect(keys).toEqual(['options:read', 'options:update'])
        expect(calls.some((call) => call.op === 'listPermissionKeys')).toBe(true)
    })

    it('普通角色返回角色内联 permissions 数组', async () => {
        const { store, calls } = createFakeStore({
            record: makeRecord({ roleKey: 'user' }),
            rolePermissions: ['options:read'],
        })
        const directory = createUserDirectory(store, profileLookup())
        await expect(directory.permissions('u1')).resolves.toEqual(['options:read'])
        expect(calls.some((call) => call.op === 'readRolePermissions' && call.value === 'user')).toBe(true)
    })

    it('permissions 非数组时返回空权限', async () => {
        const { store } = createFakeStore({
            record: makeRecord({ roleKey: 'user' }),
            rolePermissions: 'broken',
        })
        const directory = createUserDirectory(store, profileLookup())
        await expect(directory.permissions('u1')).resolves.toEqual([])
    })

    it('角色 permissions 中的非字符串元素被过滤', async () => {
        const { store } = createFakeStore({
            record: makeRecord({ roleKey: 'user' }),
            rolePermissions: ['a', 1, null, 'b'],
        })
        const directory = createUserDirectory(store, profileLookup())
        await expect(directory.permissions('u1')).resolves.toEqual(['a', 'b'])
    })

    it('查询抛异常时降级为空权限（fail-closed）并记录 info 级摘要', async () => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
        const { store } = createFakeStore({ throwOnReadUser: true })
        const directory = createUserDirectory(store, profileLookup())
        await expect(directory.permissions('u1')).resolves.toEqual([])
        expect(info).toHaveBeenCalledWith(expect.stringContaining('"permission_lookup_failed"'))
        info.mockRestore()
    })

    it('用户不存在时角色默认 user、权限为空', async () => {
        const { store, calls } = createFakeStore({ record: null, rolePermissions: [] })
        const directory = createUserDirectory(store, profileLookup())
        await expect(directory.profile('u1')).resolves.toEqual({
            nickname: '张三',
            avatar: 'https://x/a.png',
            role: 'user',
        })
        await expect(directory.permissions('u1')).resolves.toEqual([])
        expect(calls.some((call) => call.op === 'readRolePermissions' && call.value === 'user')).toBe(true)
    })
})

describe('profile', () => {
    it('数据库空资料回退令牌核验资料并合并角色', async () => {
        const { store } = createFakeStore({
            record: makeRecord({ roleKey: 'admin', email: '', nickname: '', avatar: '' }),
        })
        const directory = createUserDirectory(
            store,
            profileLookup({ email: 'x@y.z', nickname: '李四', avatar: 'https://x/b.png' }),
        )
        await expect(directory.profile('u1')).resolves.toEqual({
            nickname: '李四',
            avatar: 'https://x/b.png',
            role: 'admin',
        })
    })

    it('数据库已有昵称头像时优先使用数据库资料', async () => {
        const { store } = createFakeStore({
            record: makeRecord({ roleKey: 'user', nickname: '库内昵称', avatar: 'https://x/db.png' }),
        })
        const directory = createUserDirectory(store, profileLookup({ nickname: '旧昵称', avatar: 'https://x/old.png' }))
        await expect(directory.profile('u1')).resolves.toEqual({
            nickname: '库内昵称',
            avatar: 'https://x/db.png',
            role: 'user',
        })
    })

    it('资料查询返回 null 且库内为空时昵称头像为空且不抛错', async () => {
        const { store } = createFakeStore({
            record: makeRecord({ roleKey: 'user', nickname: '', avatar: '' }),
        })
        const directory = createUserDirectory(store, profileLookup(null))
        await expect(directory.profile('u1')).resolves.toEqual({ nickname: '', avatar: '', role: 'user' })
    })
})

describe('passwordChangedAt 与密码变更标记', () => {
    it('读取密码变更时间，记录缺失或未设置时返回 null', async () => {
        const missing = createFakeStore({ record: null })
        await expect(createUserDirectory(missing.store, profileLookup()).passwordChangedAt('u1')).resolves.toBeNull()
        const record = createFakeStore({ record: makeRecord({ passwordChangedAt: 1_800_000_000_000 }) })
        await expect(createUserDirectory(record.store, profileLookup()).passwordChangedAt('u1')).resolves.toBe(
            1_800_000_000_000,
        )
    })

    it('标记密码变更委托存储并返回新的变更时间', async () => {
        const { store, calls } = createFakeStore()
        const directory = createUserDirectory(store, profileLookup())
        await expect(directory.markPasswordChanged('u1')).resolves.toBe(1_800_000_000_000)
        expect(calls.some((call) => call.op === 'markPasswordChanged' && call.value === 'u1')).toBe(true)
    })

    it('角色分配委托存储并返回更新结果', async () => {
        const { store } = createFakeStore()
        const directory = createUserDirectory(store, profileLookup())
        await expect(directory.updateUserRole('u1', 'admin')).resolves.toEqual({ uid: 'u1', roleKey: 'admin' })
    })
})

describe('ensureUser', () => {
    it('以非空资料执行 upsert 且不抛错', async () => {
        const { store, calls } = createFakeStore()
        const directory = createUserDirectory(store, profileLookup())
        await expect(directory.ensureUser('u1')).resolves.toBeUndefined()
        const upsert = calls.find((call) => call.op === 'upsertUser')
        expect(upsert?.value).toEqual({
            uid: 'u1',
            email: 'a@b.com',
            nickname: '张三',
            avatar: 'https://x/a.png',
        })
    })

    it('资料为空时参数传空串（SQL 内做昵称兜底），不抛错', async () => {
        const { store, calls } = createFakeStore()
        const directory = createUserDirectory(store, profileLookup(null))
        await expect(directory.ensureUser('u1')).resolves.toBeUndefined()
        const upsert = calls.find((call) => call.op === 'upsertUser')
        expect(upsert?.value).toEqual({ uid: 'u1', email: '', nickname: '', avatar: '' })
    })

    it('写库异常时不抛出（降级不阻断登录）并记录 info 级摘要', async () => {
        const info = vi.spyOn(console, 'info').mockImplementation(() => undefined)
        const { store } = createFakeStore({ throwOnUpsert: true })
        const directory = createUserDirectory(store, profileLookup())
        await expect(directory.ensureUser('u1')).resolves.toBeUndefined()
        expect(info).toHaveBeenCalledWith(expect.stringContaining('"ensure_user_failed"'))
        info.mockRestore()
    })
})
