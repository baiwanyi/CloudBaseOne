/**
 * 服务层请求与查询辅助测试：覆盖白名单查询串、CSRF 头与带租户标识的 POST 请求。
 * 复用约定：mock 全局 fetch 与 sessionStorage，断言 URL、请求体与请求头，不触真实网络。
 * 关键约束：空字符串与未定义值不得进入查询串，数字 0 必须保留；租户标识不可被请求体覆盖。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildQuery } from '../apps/src/utils/query'
import { csrfHeaders, requestWithTenant } from '../apps/src/utils/request'
import { setCsrfToken } from '../apps/src/utils/token-store'

const jsonResponse = (body: unknown): Response =>
    new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    })

const createSessionStorage = (): Storage => {
    const store = new Map<string, string>()
    return {
        getItem: (key: string): string | null => store.get(key) ?? null,
        setItem: (key: string, value: string): void => {
            store.set(key, value)
        },
        removeItem: (key: string): void => {
            store.delete(key)
        },
        clear: (): void => {
            store.clear()
        },
        key: (index: number): string | null => Array.from(store.keys())[index] ?? null,
        get length(): number {
            return store.size
        },
    }
}

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('buildQuery', () => {
    it('无有效条目时返回空串', () => {
        expect(buildQuery([])).toBe('')
        expect(
            buildQuery([
                ['ip', undefined],
                ['username', ''],
            ]),
        ).toBe('')
    })

    it('保留数字 0 并编码参数值', () => {
        expect(
            buildQuery([
                ['username', '张三 a&b'],
                ['page', 0],
                ['pageSize', 20],
                ['ip', undefined],
            ]),
        ).toBe('?username=%E5%BC%A0%E4%B8%89+a%26b&page=0&pageSize=20')
    })

    it('跳过 NaN 与无穷大等非有限数字', () => {
        expect(
            buildQuery([
                ['page', Number.NaN],
                ['pageSize', Number.POSITIVE_INFINITY],
                ['ip', '127.0.0.1'],
            ]),
        ).toBe('?ip=127.0.0.1')
    })
})

describe('csrfHeaders', () => {
    it('无会话存储时返回空对象', () => {
        expect(csrfHeaders()).toEqual({})
    })

    it('存在 CSRF Token 时返回请求头', () => {
        vi.stubGlobal('sessionStorage', createSessionStorage())
        setCsrfToken('csrf-1')
        expect(csrfHeaders()).toEqual({ 'x-csrf-token': 'csrf-1' })
    })
})

describe('requestWithTenant', () => {
    it('拼接路径前缀并强制注入租户标识', async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ requestId: 'r1', result: { id: 1 } }))
        vi.stubGlobal('fetch', fetchMock)

        const result = await requestWithTenant<{ id: number }>('/content', '/admin/get', { id: 1, tenantId: 'forged' })

        expect(result).toEqual({ id: 1 })
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        expect(String(url)).toMatch(/\/content\/admin\/get$/)
        expect(init.method).toBe('POST')
        expect(JSON.parse(String(init.body))).toEqual({ id: 1, tenantId: 'default' })
    })
})
