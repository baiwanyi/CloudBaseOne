/**
 * 用户与权限目录测试：覆盖角色解析、admin 全量权限、普通角色权限、资料装配与建号幂等。
 * 复用约定：用可编程的假查询与假资料查询注入，不连 PostgreSQL 与 CloudBase。
 * 关键约束：查询异常必须降级（权限空、角色 user）而非放行；建号失败不得阻断登录。
 */
import { describe, expect, it, vi } from 'vitest'
import { createUserDirectory, type CloudProfile, type UserDirectoryQuery } from './user-directory'

/** 假查询：按 SQL 文本返回预设结果，并记录调用 */
interface FakeQueryOptions {
    readonly row?: Record<string, unknown> | null
    readonly rows?: ReadonlyArray<Record<string, unknown>>
    readonly throwOnQueryOne?: boolean
    readonly throwOnQuery?: boolean
}

function createFakeQuery(options: FakeQueryOptions = {}): {
    query: UserDirectoryQuery
    calls: Array<{ text: string; params: readonly unknown[] }>
} {
    const calls: Array<{ text: string; params: readonly unknown[] }> = []
    return {
        calls,
        query: {
            queryOne: async (text, params = []): Promise<Record<string, unknown> | null> => {
                calls.push({ text, params })
                if (options.throwOnQueryOne === true) throw new Error('db down')
                return options.row ?? null
            },
            query: async (text, params = []): Promise<{ rows: ReadonlyArray<Record<string, unknown>> }> => {
                calls.push({ text, params })
                if (options.throwOnQuery === true) throw new Error('db down')
                return { rows: options.rows ?? [] }
            },
        },
    }
}

/** 假资料查询 */
function profileLookup(profile: CloudProfile | null = { email: 'a@b.com', nickname: '张三', avatar: 'https://x/a.png' }):
    () => Promise<CloudProfile | null> {
    return async (): Promise<CloudProfile | null> => profile
}

describe('permissions', () => {
    it('admin 角色返回权限字典全量 key', async () => {
        const { query, calls } = createFakeQuery({
            row: { role_key: 'admin' },
            rows: [{ key: 'options:read' }, { key: 'options:update' }],
        })
        const directory = createUserDirectory(query, profileLookup())
        const keys = await directory.permissions('u1')
        expect(keys).toEqual(['options:read', 'options:update'])
        expect(calls.some((call) => call.text.includes('FROM cms.permissions'))).toBe(true)
    })

    it('普通角色返回角色内联 permissions 数组', async () => {
        let count = 0
        const query: UserDirectoryQuery = {
            queryOne: async (): Promise<Record<string, unknown> | null> => {
                count += 1
                return count === 1 ? { role_key: 'user' } : { permissions: ['options:read'] }
            },
            query: async (): Promise<{ rows: ReadonlyArray<Record<string, unknown>> }> => ({ rows: [] }),
        }
        const directory = createUserDirectory(query, profileLookup())
        await expect(directory.permissions('u1')).resolves.toEqual(['options:read'])
    })

    it('permissions 非数组时返回空权限', async () => {
        let count = 0
        const query: UserDirectoryQuery = {
            queryOne: async (): Promise<Record<string, unknown> | null> => {
                count += 1
                return count === 1 ? { role_key: 'user' } : { permissions: 'broken' }
            },
            query: async (): Promise<{ rows: ReadonlyArray<Record<string, unknown>> }> => ({ rows: [] }),
        }
        const directory = createUserDirectory(query, profileLookup())
        await expect(directory.permissions('u1')).resolves.toEqual([])
    })

    it('角色 permissions 中的非字符串元素被过滤', async () => {
        let count = 0
        const query: UserDirectoryQuery = {
            queryOne: async (): Promise<Record<string, unknown> | null> => {
                count += 1
                return count === 1 ? { role_key: 'user' } : { permissions: ['a', 1, null, 'b'] }
            },
            query: async (): Promise<{ rows: ReadonlyArray<Record<string, unknown>> }> => ({ rows: [] }),
        }
        const directory = createUserDirectory(query, profileLookup())
        await expect(directory.permissions('u1')).resolves.toEqual(['a', 'b'])
    })

    it('查询抛异常时降级为空权限（fail-closed）', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        const { query } = createFakeQuery({ throwOnQueryOne: true, throwOnQuery: true })
        const directory = createUserDirectory(query, profileLookup())
        await expect(directory.permissions('u1')).resolves.toEqual([])
        warn.mockRestore()
    })

    it('用户不存在时角色默认 user、权限为空', async () => {
        const { query } = createFakeQuery({ row: null, rows: [] })
        const directory = createUserDirectory(query, profileLookup())
        await expect(directory.profile('u1')).resolves.toEqual({ nickname: '张三', avatar: 'https://x/a.png', role: 'user' })
        await expect(directory.permissions('u1')).resolves.toEqual([])
    })
})

describe('profile', () => {
    it('合并 CloudBase 资料与数据库角色', async () => {
        const { query } = createFakeQuery({ row: { role_key: 'admin' } })
        const directory = createUserDirectory(query, profileLookup({ nickname: '李四', avatar: 'https://x/b.png' }))
        await expect(directory.profile('u1')).resolves.toEqual({ nickname: '李四', avatar: 'https://x/b.png', role: 'admin' })
    })

    it('资料查询返回 null 时昵称头像为空且不抛错', async () => {
        const { query } = createFakeQuery({ row: { role_key: 'user' } })
        const directory = createUserDirectory(query, profileLookup(null))
        await expect(directory.profile('u1')).resolves.toEqual({ nickname: '', avatar: '', role: 'user' })
    })
})

describe('ensureUser', () => {
    it('以非空资料执行 upsert 且不抛错', async () => {
        const { query, calls } = createFakeQuery()
        const directory = createUserDirectory(query, profileLookup())
        await expect(directory.ensureUser('u1')).resolves.toBeUndefined()
        const upsert = calls.find((call) => call.text.includes('INSERT INTO cms.users'))
        expect(upsert).toBeDefined()
        expect(upsert?.params).toEqual(['u1', 'a@b.com', '张三', 'https://x/a.png'])
        expect(upsert?.text).toContain('ON CONFLICT (uid) DO UPDATE')
    })

    it('资料为空时参数传空串（SQL 内做昵称兜底），不抛错', async () => {
        const { query, calls } = createFakeQuery()
        const directory = createUserDirectory(query, profileLookup(null))
        await expect(directory.ensureUser('u1')).resolves.toBeUndefined()
        const upsert = calls.find((call) => call.text.includes('INSERT INTO cms.users'))
        expect(upsert?.params).toEqual(['u1', '', '', ''])
        expect(upsert?.text).toContain("substring($1 FOR 6)")
    })

    it('写库异常时不抛出（降级不阻断登录）并告警', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
        const { query } = createFakeQuery({ throwOnQuery: true })
        const directory = createUserDirectory(query, profileLookup())
        await expect(directory.ensureUser('u1')).resolves.toBeUndefined()
        expect(warn).toHaveBeenCalled()
        warn.mockRestore()
    })
})
