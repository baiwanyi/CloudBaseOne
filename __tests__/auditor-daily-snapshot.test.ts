/**
 * 审计器每日快照触发测试：覆盖未配置跳过、请求构造与成功转发、非 2xx 与网络超时归一及审计入口接线。
 * 复用约定：注入 fetcher 桩直接调用 triggerDailySnapshot，不连接网络与数据库。
 * 关键约束：任何异常均不抛出；未配置地址或密钥不发起请求。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { triggerDailySnapshot } from '../cloudfunctions/auditor/lib/daily-snapshot'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

function jsonResponse(status: number, body: unknown): Response {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

describe('审计器每日快照触发', () => {
    it('未配置系统服务地址或内部任务密钥时跳过且不发起请求', async () => {
        let isFetched = false
        const fetcher = async (): Promise<Response> => {
            isFetched = true
            return jsonResponse(200, { result: { created: 1, failed: 0, skipped: false } })
        }
        for (const options of [
            { baseUrl: null, opsKey: 'ops-key' },
            { baseUrl: 'https://ops.example.test', opsKey: null },
            { baseUrl: '', opsKey: '' },
        ]) {
            const result = await triggerDailySnapshot(options, fetcher)
            expect(result).toMatchObject({ requested: false, created: 0, failed: 0, skipped: false })
            expect(result.reason).toContain('未配置')
        }
        expect(isFetched).toBe(false)
    })

    it('按配置调用系统内部每日快照端点并转发创建与跳过计数', async () => {
        const calls: { readonly url: string; readonly init?: RequestInit }[] = []
        const fetcher = async (url: string, init?: RequestInit): Promise<Response> => {
            calls.push({ url, ...(init === undefined ? {} : { init }) })
            return jsonResponse(200, { requestId: 'r1', result: { created: 1, failed: 0, skipped: false } })
        }
        const result = await triggerDailySnapshot({ baseUrl: 'https://ops.example.test/', opsKey: 'ops-key' }, fetcher)
        expect(result).toEqual({ requested: true, created: 1, failed: 0, skipped: false, reason: null })
        expect(calls[0]?.url).toBe('https://ops.example.test/system/internal/snapshots/daily')
        expect(calls[0]?.init?.method).toBe('POST')
        const headers = calls[0]?.init?.headers as Record<string, string> | undefined
        expect(headers?.['Authorization']).toBe('Bearer ops-key')
        expect(headers?.['Content-Type']).toBe('application/json')

        const skipped = await triggerDailySnapshot({ baseUrl: 'https://ops.example.test', opsKey: 'ops-key' }, async () =>
            jsonResponse(200, { requestId: 'r2', result: { created: 0, failed: 0, skipped: true } }),
        )
        expect(skipped).toEqual({ requested: true, created: 0, failed: 0, skipped: true, reason: null })
    })

    it('非 2xx、超时与网络失败归一为失败结果且不抛出', async () => {
        const serverError = await triggerDailySnapshot(
            { baseUrl: 'https://ops.example.test', opsKey: 'ops-key' },
            async () => jsonResponse(503, { code: 'SERVICE_UNAVAILABLE' }),
        )
        expect(serverError).toMatchObject({ requested: true, created: 0, failed: 1, skipped: false })
        expect(serverError.reason).toContain('HTTP 503')

        const malformed = await triggerDailySnapshot(
            { baseUrl: 'https://ops.example.test', opsKey: 'ops-key' },
            async () => jsonResponse(200, { requestId: 'r3' }),
        )
        expect(malformed).toMatchObject({ requested: true, failed: 1, skipped: false })

        const aborted = await triggerDailySnapshot(
            { baseUrl: 'https://ops.example.test', opsKey: 'ops-key' },
            async () => {
                const error = new Error('aborted')
                error.name = 'AbortError'
                throw error
            },
        )
        expect(aborted).toMatchObject({ requested: true, failed: 1, skipped: false })
        expect(aborted.reason).toContain('超时')

        const offline = await triggerDailySnapshot(
            { baseUrl: 'https://ops.example.test', opsKey: 'ops-key' },
            async () => {
                throw new Error('ECONNREFUSED')
            },
        )
        expect(offline).toMatchObject({ requested: true, failed: 1, skipped: false })
        expect(offline.reason).toContain('失败')
    })

    it('审计器入口与配置接入每日快照触发', () => {
        const index = read('cloudfunctions/auditor/index.ts')
        expect(index).toContain("import { triggerDailySnapshot } from './lib/daily-snapshot'")
        expect(index).toContain("readEnvString('SYSTEM_SERVICE_URL')")
        expect(index).toContain("readEnvString('SYSTEM_OPS_KEY')")
        expect(index).toContain('dailySnapshot:')
        const fnConfig = read('cloudfunctions/auditor/function.config.ts')
        expect(fnConfig).toContain("'SYSTEM_SERVICE_URL'")
        expect(fnConfig).toContain("'SYSTEM_OPS_KEY'")
    })
})
