/**
 * HTTP 客户端认证头注入测试：验证 Bearer 令牌附加、无令牌不附加与读取异常不阻断。
 * 复用约定：通过 vi.stubGlobal 注入 fetch，直接调用 packages/http 的 createHttpClient。
 * 关键约束：Authorization 只在取得令牌时注入；getAuthHeaders 异常不得使请求失败。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createHttpClient, unwrapFunctionResponse } from '@packages/http'

const jsonResponse = (): Response =>
    new Response(JSON.stringify({ requestId: 'r1', result: { ok: true } }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    })

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('认证头注入', () => {
    it('携带 Bearer 认证头', async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse())
        vi.stubGlobal('fetch', fetchMock)
        const client = createHttpClient({
            baseUrl: 'https://gateway.example.com',
            getAuthHeaders: async () => ({ Authorization: 'Bearer token-1' }),
            unwrap: unwrapFunctionResponse,
        })
        const data = await client.request<{ ok: boolean }>('/product/admin/products/list', { method: 'POST', body: '{}' })
        expect(data).toEqual({ ok: true })
        const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        const headers = new Headers(init.headers)
        expect(headers.get('authorization')).toBe('Bearer token-1')
    })

    it('无令牌时不注入 Authorization', async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse())
        vi.stubGlobal('fetch', fetchMock)
        const client = createHttpClient({
            baseUrl: 'https://gateway.example.com',
            getAuthHeaders: async () => ({}),
            unwrap: unwrapFunctionResponse,
        })
        await client.request('/x', { method: 'POST', body: '{}' })
        const [, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        expect(new Headers(init.headers).has('authorization')).toBe(false)
    })

    it('令牌读取异常不阻断请求', async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse())
        vi.stubGlobal('fetch', fetchMock)
        const client = createHttpClient({
            baseUrl: 'https://gateway.example.com',
            getAuthHeaders: async () => {
                throw new Error('sdk unavailable')
            },
            unwrap: unwrapFunctionResponse,
        })
        await expect(client.request('/x', { method: 'POST', body: '{}' })).resolves.toEqual({ ok: true })
    })
})
