/**
 * 配置连接测试单测：覆盖白名单匹配、私网地址拦截、DNS 解析、超时/失败与默认 fetch 约束。
 * 复用约定：注入 lookup 与 request 桩，不发起真实 DNS 与网络请求；仅默认 fetch 用全局桩验证参数。
 * 关键约束：未配置白名单拒绝全部目标；私网与保留地址拦截；默认请求为 HEAD、禁重定向、带中止信号。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { isHostAllowed, isPrivateAddress, testConnectionTarget } from '../cloudfunctions/options/lib/test-connection'

const PUBLIC_LOOKUP = async (): Promise<readonly { address: string }[]> => [{ address: '93.184.216.34' }]

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('连接测试地址与白名单校验', () => {
    it('识别 IPv4 与 IPv6 私网、回环、链路本地、CGNAT、组播与保留地址', () => {
        expect(isPrivateAddress('127.0.0.1')).toBe(true)
        expect(isPrivateAddress('10.0.0.1')).toBe(true)
        expect(isPrivateAddress('172.16.0.1')).toBe(true)
        expect(isPrivateAddress('172.31.255.255')).toBe(true)
        expect(isPrivateAddress('192.168.1.1')).toBe(true)
        expect(isPrivateAddress('169.254.1.1')).toBe(true)
        expect(isPrivateAddress('100.64.0.1')).toBe(true)
        expect(isPrivateAddress('0.0.0.0')).toBe(true)
        expect(isPrivateAddress('224.0.0.1')).toBe(true)
        expect(isPrivateAddress('8.8.8.8')).toBe(false)
        expect(isPrivateAddress('172.32.0.1')).toBe(false)
        expect(isPrivateAddress('1.1.1.1')).toBe(false)
        expect(isPrivateAddress('::1')).toBe(true)
        expect(isPrivateAddress('::')).toBe(true)
        expect(isPrivateAddress('fc00::1')).toBe(true)
        expect(isPrivateAddress('fd12::1')).toBe(true)
        expect(isPrivateAddress('fe80::1')).toBe(true)
        expect(isPrivateAddress('ff02::1')).toBe(true)
        expect(isPrivateAddress('2001:db8::1')).toBe(true)
        expect(isPrivateAddress('::ffff:127.0.0.1')).toBe(true)
        expect(isPrivateAddress('::ffff:8.8.8.8')).toBe(false)
        expect(isPrivateAddress('2001:4860:4860::8888')).toBe(false)
        expect(isPrivateAddress('not-an-ip')).toBe(true)
    })

    it('白名单支持精确主机与 . 后缀（匹配子域与根域）', () => {
        const allowList = ['api.example.com', '.example.org']
        expect(isHostAllowed('api.example.com', allowList)).toBe(true)
        expect(isHostAllowed('API.Example.COM', allowList)).toBe(true)
        expect(isHostAllowed('a.example.org', allowList)).toBe(true)
        expect(isHostAllowed('example.org', allowList)).toBe(true)
        expect(isHostAllowed('other.example.net', allowList)).toBe(false)
        expect(isHostAllowed('example.com', allowList)).toBe(false)
        expect(isHostAllowed('example.org', [])).toBe(false)
    })
})

describe('testConnectionTarget', () => {
    it('未配置白名单时拒绝目标，非法地址先返回 INVALID_TARGET', async () => {
        await expect(testConnectionTarget('not-a-url', null)).rejects.toMatchObject({
            status: 400,
            code: 'INVALID_TARGET',
        })
        await expect(testConnectionTarget('ftp://example.com', ['example.com'])).rejects.toMatchObject({
            status: 400,
            code: 'INVALID_TARGET',
        })
        await expect(testConnectionTarget('https://user:pass@example.com', ['example.com'])).rejects.toMatchObject({
            status: 400,
            code: 'INVALID_TARGET',
        })
        await expect(testConnectionTarget('https://example.com/ping', null)).rejects.toMatchObject({
            status: 400,
            code: 'TEST_CONNECTION_DISABLED',
        })
        await expect(testConnectionTarget('https://example.com/ping', [])).rejects.toMatchObject({
            status: 400,
            code: 'TEST_CONNECTION_DISABLED',
        })
    })

    it('白名单外主机与解析到私网的地址返回 403 TARGET_FORBIDDEN', async () => {
        await expect(
            testConnectionTarget('https://evil.example.net/x', ['example.com'], { lookup: PUBLIC_LOOKUP }),
        ).rejects.toMatchObject({ status: 403, code: 'TARGET_FORBIDDEN' })
        await expect(
            testConnectionTarget('https://api.example.com/x', ['api.example.com'], {
                lookup: async () => [{ address: '10.0.0.8' }],
            }),
        ).rejects.toMatchObject({ status: 403, code: 'TARGET_FORBIDDEN' })
        await expect(
            testConnectionTarget('https://127.0.0.1/x', ['127.0.0.1']),
        ).rejects.toMatchObject({ status: 403, code: 'TARGET_FORBIDDEN' })
    })

    it('DNS 解析失败返回不可达结果', async () => {
        const result = await testConnectionTarget('https://api.example.com/x', ['api.example.com'], {
            lookup: async () => {
                throw new Error('ENOTFOUND')
            },
        })
        expect(result).toEqual({ reachable: false, status: null, latencyMs: 0, message: '域名解析失败' })
    })

    it('可达与超时/失败结果区分', async () => {
        const ok = await testConnectionTarget('https://api.example.com/health', ['api.example.com'], {
            lookup: PUBLIC_LOOKUP,
            request: async () => ({ status: 204 }),
        })
        expect(ok.reachable).toBe(true)
        expect(ok.status).toBe(204)
        expect(ok.latencyMs).toBeGreaterThanOrEqual(0)
        expect(ok.message).toBe('目标可达（HTTP 204）')

        const aborted = Object.assign(new Error('aborted'), { name: 'AbortError' })
        const timeout = await testConnectionTarget('https://api.example.com/health', ['api.example.com'], {
            lookup: PUBLIC_LOOKUP,
            request: async () => {
                throw aborted
            },
        })
        expect(timeout.reachable).toBe(false)
        expect(timeout.message).toBe('连接超时')

        const failed = await testConnectionTarget('https://api.example.com/health', ['api.example.com'], {
            lookup: PUBLIC_LOOKUP,
            request: async () => {
                throw new Error('ECONNREFUSED')
            },
        })
        expect(failed.reachable).toBe(false)
        expect(failed.message).toBe('连接失败')
    })

    it('默认请求使用 HEAD、禁止重定向并携带中止信号', async () => {
        const fetchMock = vi.fn().mockResolvedValue({ status: 200 })
        vi.stubGlobal('fetch', fetchMock)
        const result = await testConnectionTarget('https://api.example.com/health', ['api.example.com'], {
            lookup: PUBLIC_LOOKUP,
        })
        expect(result.reachable).toBe(true)
        expect(result.status).toBe(200)
        expect(fetchMock).toHaveBeenCalledTimes(1)
        const [urlArg, initArg] = fetchMock.mock.calls[0] as [string, RequestInit]
        expect(urlArg).toBe('https://api.example.com/health')
        expect(initArg.method).toBe('HEAD')
        expect(initArg.redirect).toBe('manual')
        expect(initArg.signal).toBeInstanceOf(AbortSignal)
    })
})
