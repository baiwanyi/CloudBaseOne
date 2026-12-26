/**
 * 服务层请求与查询辅助测试：覆盖白名单查询串与带路径前缀的 POST 请求。
 * 复用约定：mock 全局 fetch，断言 URL、请求体与请求头，不触真实网络。
 * 关键约束：空字符串与未定义值不得进入查询串，数字 0 必须保留；路径前缀与请求体原样送达。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildQuery } from '../apps/src/utils/query'
import { requestWithTenant } from '../apps/src/utils/request'

const jsonResponse = (body: unknown): Response =>
    new Response(JSON.stringify(body), {
        status: 200,
        headers: { 'content-type': 'application/json' },
    })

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

describe('requestWithTenant', () => {
    it('拼接路径前缀并原样发送请求体', async () => {
        const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ requestId: 'r1', result: { id: 1 } }))
        vi.stubGlobal('fetch', fetchMock)

        const result = await requestWithTenant<{ id: number }>('/content', '/admin/get', { id: 1 })

        expect(result).toEqual({ id: 1 })
        const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit]
        expect(String(url)).toMatch(/\/content\/admin\/get$/)
        expect(init.method).toBe('POST')
        expect(JSON.parse(String(init.body))).toEqual({ id: 1 })
    })
})
