/**
 * 系统配置服务测试：覆盖 V4 包络解包与公开批量读取的请求/错误分支。
 * 复用约定：mock 全局 fetch，断言请求体携带 tenantId 与键集合，不触真实网络。
 * 关键约束：失败包络与非 JSON 响应必须抛可识别错误，空键集合仍发起请求由后端判空。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { unwrapFunctionResponse } from '@packages/http'
import { fetchPublicOptions } from '../apps/src/services/options.service'

const okResponse = (result: unknown): Response =>
    ({
        ok: true,
        status: 200,
        headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
        json: async () => ({ requestId: 'r1', result }),
    }) as unknown as Response

const failResponse = (code: string, message: string): Response =>
    ({
        ok: true,
        status: 200,
        headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null) },
        json: async () => ({ requestId: 'r1', code, message }),
    }) as unknown as Response

const okResultData = (data: unknown): unknown => ({ requestId: 'r1', result: data })

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('unwrapFunctionResponse', () => {
    it('含 result 键时返回 result', () => {
        expect(unwrapFunctionResponse(okResultData({ a: '1' }))).toEqual({ a: '1' })
    })

    it('result 为 null 时按成功返回 null', () => {
        expect(unwrapFunctionResponse(okResultData(null))).toBeNull()
    })

    it('失败包络抛出带错误码的异常', () => {
        const body = { requestId: 'r1', code: 'PARAMS_INVALID', message: '键名不合法' }
        try {
            unwrapFunctionResponse(body)
            throw new Error('期望抛出业务错误')
        } catch (error) {
            expect(error).toMatchObject({ name: 'ApiBizError', code: 'PARAMS_INVALID', message: '键名不合法' })
        }
    })

    it('非对象响应抛出格式错误', () => {
        expect(() => unwrapFunctionResponse(null)).toThrow(/格式错误/)
    })
})

describe('fetchPublicOptions', () => {
    it('发送 tenantId 与键集合并返回数据', async () => {
        const fetchMock = vi.fn().mockResolvedValue(okResponse({ page_size: '20', site_name: null }))
        vi.stubGlobal('fetch', fetchMock)

        const values = await fetchPublicOptions(['page_size', 'site_name'])

        expect(values).toEqual({ page_size: '20', site_name: null })
        const body = JSON.parse(fetchMock.mock.calls[0][1].body as string) as { tenantId: string; keys: string[] }
        expect(body.tenantId).toBe('default')
        expect(body.keys).toEqual(['page_size', 'site_name'])
    })

    it('失败包络抛出带错误码的异常', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(failResponse('BAD_REQUEST', '参数错误')))
        await expect(fetchPublicOptions(['page_size'])).rejects.toMatchObject({
            name: 'ApiBizError',
            code: 'BAD_REQUEST',
        })
    })

    it('非 JSON 响应抛出格式错误', async () => {
        const response = {
            ok: true,
            status: 200,
            headers: { get: () => 'text/html' },
        } as unknown as Response
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
        await expect(fetchPublicOptions(['page_size'])).rejects.toThrow(/非 JSON/)
    })

    it('HTTP 非 2xx 抛出状态码错误', async () => {
        const response = {
            ok: false,
            status: 500,
            headers: { get: () => null },
        } as unknown as Response
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
        await expect(fetchPublicOptions(['page_size'])).rejects.toThrow(/500/)
    })
})
