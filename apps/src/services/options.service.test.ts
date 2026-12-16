/**
 * 系统配置服务测试：覆盖六字段包络解包与公开批量读取的请求/错误分支。
 * 复用约定：mock 全局 fetch，断言请求体携带 tenantId 与键集合，不触真实网络。
 * 关键约束：非 ok 响应与非 JSON 响应必须抛可识别错误，空键集合仍发起请求由后端判空。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchPublicOptions, unwrapOptionsEnvelope } from './options.service'

const okResponse = (data: unknown, ok = true): Response => ({
    ok: true,
    status: 200,
    headers: { get: (name: string) => name.toLowerCase() === 'content-type' ? 'application/json' : null },
    json: async () => ({ ok, requestId: 'r1', action: 'public.options.batch', data, error: ok ? null : { code: 'BAD_REQUEST', message: '参数错误' }, meta: { attempts: 0, durationMs: 1 } }),
} as unknown as Response)

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('unwrapOptionsEnvelope', () => {
    it('ok=true 时返回 data', () => {
        expect(unwrapOptionsEnvelope(okResponseData({ a: '1' }))).toEqual({ a: '1' })
    })

    it('ok=false 时抛出带错误码的异常', () => {
        const body = { ok: false, data: null, error: { code: 'PARAMS_INVALID', message: '键名不合法' } }
        expect(() => unwrapOptionsEnvelope(body)).toThrow(/PARAMS_INVALID/)
    })

    it('非对象响应抛出格式错误', () => {
        expect(() => unwrapOptionsEnvelope(null)).toThrow(/格式错误/)
    })
})

const okResponseData = (data: unknown): unknown => ({
    ok: true,
    requestId: 'r1',
    action: 'public.options.batch',
    data,
    error: null,
    meta: { attempts: 0, durationMs: 1 },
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

    it('非 ok 包络抛出错误', async () => {
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse(null, false)))
        await expect(fetchPublicOptions(['page_size'])).rejects.toThrow(/BAD_REQUEST/)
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
        const response = { ok: false, status: 500 } as unknown as Response
        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))
        await expect(fetchPublicOptions(['page_size'])).rejects.toThrow(/500/)
    })
})
