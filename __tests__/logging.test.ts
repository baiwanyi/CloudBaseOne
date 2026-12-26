import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
    normalizeScopeKey,
    parseRoutePath,
    redactErrorText,
    redactSensitive,
    resolveLogTypes,
    runCompletionLog,
    type LogRecord,
    type LogSink,
} from '@packages/fn'
import { shouldRunAudit } from '../cloudfunctions/system/lib/audit-runner'
import { escapeCsvCell, toCsv } from '../cloudfunctions/system/lib/csv'
import { toOperationLogPayload } from '../packages/fn/logging-store'

describe('日志脱敏与净化', () => {
    it('遮盖敏感键并截断超长字符串', () => {
        const input = {
            username: 'alice',
            password: 'secret-123',
            accessToken: 'token-value',
            note: 'x'.repeat(100),
            nested: { api_key: 'k', safe: 42 },
        }
        const result = redactSensitive(input) as Record<string, unknown>
        expect(result['username']).toBe('alice')
        expect(result['password']).toBe('[redacted]')
        expect(result['accessToken']).toBe('[redacted]')
        expect(String(result['note']).length).toBeLessThanOrEqual(64)
        expect((result['nested'] as Record<string, unknown>)['api_key']).toBe('[redacted]')
        expect((result['nested'] as Record<string, unknown>)['safe']).toBe(42)
    })

    it('剔除换行控制字符防止日志注入', () => {
        expect(redactSensitive('line1\r\nline2')).toBe('line1  line2')
    })

    it('超过递归深度上限时返回遮盖标记', () => {
        const deep = { a: { b: { c: { d: { e: { f: 'value' } } } } } }
        const result = redactSensitive(deep) as Record<string, unknown>
        expect(JSON.stringify(result)).not.toContain('value')
    })

    it('异常摘要遮盖 Bearer、敏感键值与 JWT，并净化控制字符、限长', () => {
        const jwt = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1MSJ9.signature'
        const error = new Error(
            `GET https://api.example.com?apikey=secret-key\r\nAuthorization: Bearer ${jwt}\r\ncookie=wbo_sid=abc123`,
        )
        const summary = redactErrorText(error, 200)
        expect(summary).toContain('Error:')
        expect(summary).not.toContain('secret-key')
        expect(summary).not.toContain(jwt)
        expect(summary).not.toContain('abc123')
        expect(summary).not.toContain('\r')
        expect(summary).not.toContain('\n')
        expect(summary).toContain('[redacted]')
        expect(redactErrorText('x'.repeat(300), 50).length).toBe(50)
    })
})

describe('日志分流与路径解析', () => {
    it('按方法、状态与包络结果分流操作、错误与安全日志', () => {
        expect(resolveLogTypes('POST', 200, true, '/admin/create', [])).toEqual(['operation'])
        expect(resolveLogTypes('POST', 200, false, '/admin/create', [])).toEqual([])
        expect(resolveLogTypes('GET', 200, true, '/logs', [])).toEqual([])
        expect(resolveLogTypes('GET', 401, false, '/logs', [])).toEqual(['security'])
        expect(resolveLogTypes('GET', 500, false, '/logs', [])).toEqual(['error'])
        expect(resolveLogTypes('POST', 200, true, '/logs', ['/logs'])).toEqual([])
    })

    it('解析模块、动作与资源 ID', () => {
        expect(parseRoutePath('PATCH', '/admin/update/42')).toEqual({
            module: 'admin',
            action: 'update',
            targetId: '42',
        })
        expect(parseRoutePath('POST', '/admin/create')).toEqual({ module: 'admin', action: 'create', targetId: null })
    })

    it('作用域主键仅含平台允许字符', () => {
        expect(normalizeScopeKey('1.2.3.4:log:export')).toMatch(/^[A-Za-z0-9_-]+$/u)
    })
})

describe('操作日志载荷映射与落库编排', () => {
    const baseRecord: LogRecord = {
        type: 'operation',
        requestId: 'req-1',
        tenantId: 1,
        uid: 'u1',
        module: 'product',
        action: 'update',
        targetId: '12',
        route: 'POST /product/update/12',
        method: 'POST',
        path: '/product/update/12',
        ip: '1.2.3.4',
        status: 200,
        durationMs: 12,
        message: null,
        timestamp: 1,
    }

    it('按类型生成默认摘要并截断超长字段与脱敏 Diff', () => {
        expect(toOperationLogPayload(baseRecord).message).toBe('POST /product/update/12（HTTP 200）')
        expect(toOperationLogPayload({ ...baseRecord, type: 'error' }).message).toBe(
            '接口异常：POST /product/update/12（HTTP 200）',
        )
        expect(toOperationLogPayload({ ...baseRecord, type: 'security' }).message).toBe(
            '访问被拒绝：POST /product/update/12（HTTP 200）',
        )
        const payload = toOperationLogPayload({
            ...baseRecord,
            module: 'm'.repeat(200),
            action: 'a'.repeat(200),
            path: `/${'p'.repeat(600)}`,
            message: 'x'.repeat(2500),
            before: { title: '旧', password: 'secret' },
            after: ['not-object'],
        })
        expect(payload.module).toHaveLength(128)
        expect(payload.action).toHaveLength(128)
        expect(payload.apiPath).toHaveLength(512)
        expect(payload.message).toHaveLength(2000)
        expect(payload.beforeJson).toEqual({ title: '旧', password: '[redacted]' })
        expect(payload.afterJson).toBeNull()
    })

    it('完成钩子按结果落库并在写入失败时降级到失败队列', async () => {
        const written: LogRecord[] = []
        const failures: unknown[] = []
        const sink: LogSink = {
            write: async (record) => {
                written.push(record)
            },
            writeFailure: async (entry) => {
                failures.push(entry)
            },
        }
        const scope = { requestId: 'req-1', startedAt: 1, clientIp: '1.2.3.4', bodyBytes: 0, bodyDigest: '' }
        const context = {
            scope,
            result: { status: 200, payload: { requestId: 'req-1', result: {} } },
            method: 'POST',
            path: '/product/update/12',
            durationMs: 8,
            action: 'product.update',
            uid: 'u1',
            tenantId: 1,
            authMode: 'session',
            before: { title: '旧' },
        }
        await runCompletionLog(context, sink)
        expect(written).toHaveLength(1)
        expect(written[0]).toMatchObject({
            type: 'operation',
            module: 'product',
            action: 'product.update',
            targetId: '12',
            before: { title: '旧' },
        })

        written.length = 0
        await runCompletionLog(
            { ...context, method: 'GET', path: '/product/list', result: { status: 200, payload: { requestId: 'r', result: [] } } },
            sink,
        )
        expect(written).toHaveLength(0)

        await runCompletionLog(
            { ...context, result: { status: 401, payload: { requestId: 'r', code: 'AUTH_INVALID', message: '未登录' } } },
            sink,
        )
        expect(written[0]?.type).toBe('security')

        written.length = 0
        await runCompletionLog(
            { ...context, result: { status: 500, payload: { requestId: 'r', code: 'INTERNAL_ERROR', message: '失败' } } },
            sink,
        )
        expect(written[0]?.type).toBe('error')

        written.length = 0
        await runCompletionLog(context, sink, ['/product/update/12'])
        expect(written).toHaveLength(0)

        const failingSink: LogSink = {
            write: async () => {
                throw new Error('RDB unavailable')
            },
            writeFailure: async (entry) => {
                failures.push(entry)
            },
        }
        await expect(runCompletionLog(context, failingSink)).resolves.toBeUndefined()
        expect(failures).toHaveLength(1)
    })
})

describe('日志存储切换 PG', () => {
    it('共享写入器经 operation_log_insert 落库且使用 GATEWAY，旧文档库日志集合不再引用', () => {
        const source = readFileSync(resolve(process.cwd(), 'packages/fn/logging-store.ts'), 'utf8')
        expect(source).toContain("'operation_log_insert'")
        expect(source).toContain("endPointMode: 'GATEWAY'")
        expect(source).toContain('DEFAULT_TENANT_ID')
        expect(source).not.toContain('cb_operation_logs')
        expect(source).not.toContain('accessLogs')
        const constants = readFileSync(resolve(process.cwd(), 'packages/fn/logging.constants.ts'), 'utf8')
        expect(constants).not.toContain('cb_access_logs')
        expect(constants).not.toContain('cb_operation_logs')
        expect(constants).toContain('cb_audit_failed_queue')
    })
})

describe('CSV 导出防护', () => {
    it('为公式前缀添加单引号并转义双引号', () => {
        expect(escapeCsvCell('=SUM(A1:A2)')).toBe('"\'=SUM(A1:A2)"')
        expect(escapeCsvCell('+cmd')).toBe('"\'+cmd"')
        expect(escapeCsvCell('a"b')).toBe('"a""b"')
        expect(escapeCsvCell(null)).toBe('""')
    })

    it('按白名单列输出表头与数据行', () => {
        const csv = toCsv(['type', 'action'], [{ type: 'operation', action: 'create', secret: 'x' }])
        expect(csv).toBe('"type","action"\r\n"operation","create"')
    })
})

describe('审计哨兵 24 小时节流', () => {
    const DAY = 24 * 60 * 60 * 1000
    const now = 1_800_000_000_000

    it('无历史运行记录时允许执行', () => {
        expect(shouldRunAudit(null, now)).toBe(true)
    })

    it('距上次运行不足 24 小时时跳过', () => {
        expect(shouldRunAudit(now - DAY + 1, now)).toBe(false)
        expect(shouldRunAudit(now, now)).toBe(false)
    })

    it('达到或超过 24 小时时允许再次执行', () => {
        expect(shouldRunAudit(now - DAY, now)).toBe(true)
        expect(shouldRunAudit(now - 2 * DAY, now)).toBe(true)
    })
})
