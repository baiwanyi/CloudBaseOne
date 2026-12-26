/**
 * 租户身份解析单元测试：覆盖 Bearer 提取、令牌时间窗、uid 平台核验与 tenant_user 状态校验。
 * 复用约定：注入内存 verifyUid 与 resolveIdentity，直接调用 packages/fn/tenant-auth 的纯函数。
 * 关键约束：缺令牌、过期、iat 超窗、核验失败、未绑定或禁用一律返回 null。
 */
import { describe, expect, it, vi } from 'vitest'
import { extractBearerToken, resolveTenantIdentity } from '@packages/fn/tenant-auth'

const NOW = 1_800_000_000

function makeToken(payload: Record<string, unknown>): string {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url')
    return `header.${body}.signature`
}

function activeResolve(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        tenantId: 1,
        roleCode: 'platform_admin',
        status: 'ACTIVE',
        userName: '管理员',
        storeIds: [2, 3],
        ...overrides,
    }
}

describe('extractBearerToken', () => {
    it('解析 Bearer 令牌并忽略大小写与首尾空白', () => {
        expect(extractBearerToken('Bearer abc.def.ghi')).toBe('abc.def.ghi')
        expect(extractBearerToken('  bearer token-1  ')).toBe('token-1')
    })

    it('拒绝缺失、非 Bearer 与空令牌', () => {
        expect(extractBearerToken(undefined)).toBeNull()
        expect(extractBearerToken('')).toBeNull()
        expect(extractBearerToken('Basic abc')).toBeNull()
        expect(extractBearerToken('Bearer ')).toBeNull()
    })
})

describe('resolveTenantIdentity', () => {
    it('合法令牌返回租户身份与 6 角色矩阵权限', async () => {
        const verifyUid = vi.fn(async (uid: string) => uid)
        const resolveIdentity = vi.fn(async () => activeResolve())
        const identity = await resolveTenantIdentity({
            authorization: `Bearer ${makeToken({ uid: 'u1', exp: NOW + 3600, iat: NOW - 60 })}`,
            verifyUid,
            resolveIdentity,
            nowSeconds: NOW,
        })
        expect(identity).not.toBeNull()
        expect(identity?.uid).toBe('u1')
        expect(identity?.tenantId).toBe(1)
        expect(identity?.roleCode).toBe('platform_admin')
        expect(identity?.storeIds).toEqual([2, 3])
        expect(identity?.permissions).toHaveLength(30)
        expect(verifyUid).toHaveBeenCalledWith('u1', expect.any(String))
    })

    it('缺少或格式错误的令牌直接拒绝且不触发核验', async () => {
        const verifyUid = vi.fn(async (uid: string) => uid)
        for (const authorization of [undefined, 'Token a.b.c', `Bearer ${'a.b'}`]) {
            const identity = await resolveTenantIdentity({
                authorization,
                verifyUid,
                resolveIdentity: async () => activeResolve(),
                nowSeconds: NOW,
            })
            expect(identity).toBeNull()
        }
        expect(verifyUid).not.toHaveBeenCalled()
    })

    it('过期、iat 超 7 天或未来时间戳一律拒绝', async () => {
        const cases = [
            { uid: 'u1', exp: NOW - 1, iat: NOW - 60 },
            { uid: 'u1', exp: NOW + 3600, iat: NOW - 8 * 24 * 3600 },
            { uid: 'u1', exp: NOW + 3600, iat: NOW + 10 },
            { uid: 'u1', exp: NOW + 3600 },
        ]
        for (const payload of cases) {
            const identity = await resolveTenantIdentity({
                authorization: `Bearer ${makeToken(payload)}`,
                verifyUid: async (uid) => uid,
                resolveIdentity: async () => activeResolve(),
                nowSeconds: NOW,
            })
            expect(identity).toBeNull()
        }
    })

    it('uid 候选逐个平台核验，任一命中即可', async () => {
        const verifyUid = vi.fn(async (uid: string) => (uid === 'sub-1' ? uid : null))
        const identity = await resolveTenantIdentity({
            authorization: `Bearer ${makeToken({ uid: 'local-1', sub: 'sub-1', exp: NOW + 3600, iat: NOW - 60 })}`,
            verifyUid,
            resolveIdentity: async () => activeResolve(),
            nowSeconds: NOW,
        })
        expect(identity?.uid).toBe('sub-1')
        expect(verifyUid).toHaveBeenCalledTimes(2)
    })

    it('核验异常、核验不匹配与身份查询异常均 fail-closed', async () => {
        const token = `Bearer ${makeToken({ uid: 'u1', exp: NOW + 3600, iat: NOW - 60 })}`
        const nullCase = await resolveTenantIdentity({
            authorization: token,
            verifyUid: async () => null,
            resolveIdentity: async () => activeResolve(),
            nowSeconds: NOW,
        })
        expect(nullCase).toBeNull()
        const throwCase = await resolveTenantIdentity({
            authorization: token,
            verifyUid: async () => { throw new Error('gateway down') },
            resolveIdentity: async () => activeResolve(),
            nowSeconds: NOW,
        })
        expect(throwCase).toBeNull()
        const rpcThrow = await resolveTenantIdentity({
            authorization: token,
            verifyUid: async (uid) => uid,
            resolveIdentity: async () => { throw new Error('rpc down') },
            nowSeconds: NOW,
        })
        expect(rpcThrow).toBeNull()
    })

    it('未绑定 tenant_user、禁用或非法角色一律拒绝', async () => {
        const token = `Bearer ${makeToken({ uid: 'u1', exp: NOW + 3600, iat: NOW - 60 })}`
        const outputs: unknown[] = [
            null,
            activeResolve({ status: 'DISABLED' }),
            activeResolve({ roleCode: 'custom_role' }),
            activeResolve({ tenantId: 0 }),
            activeResolve({ tenantId: 'abc' }),
        ]
        for (const output of outputs) {
            const identity = await resolveTenantIdentity({
                authorization: token,
                verifyUid: async (uid) => uid,
                resolveIdentity: async () => output,
                nowSeconds: NOW,
            })
            expect(identity).toBeNull()
        }
    })

    it('字符串数值与重复门店编号被规范化', async () => {
        const identity = await resolveTenantIdentity({
            authorization: `Bearer ${makeToken({ uid: 'u1', exp: NOW + 3600, iat: NOW - 60 })}`,
            verifyUid: async (uid) => uid,
            resolveIdentity: async () => activeResolve({ tenantId: '1', storeIds: ['2', 2, 'bad', -1] }),
            nowSeconds: NOW,
        })
        expect(identity?.tenantId).toBe(1)
        expect(identity?.storeIds).toEqual([2])
    })
})
