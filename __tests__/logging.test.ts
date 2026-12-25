import { describe, expect, it } from 'vitest'
import { normalizeScopeKey, parseRoutePath, redactErrorText, redactSensitive, resolveLogTypes } from '@packages/fn'
import { shouldRunAudit } from '../cloudfunctions/system/lib/audit-runner'
import { escapeCsvCell, toCsv } from '../cloudfunctions/system/lib/csv'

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
    it('按方法、状态与包络结果分流四类系统日志', () => {
        expect(resolveLogTypes('POST', 200, true, '/admin/create', [])).toEqual(['access', 'operation'])
        expect(resolveLogTypes('POST', 200, false, '/admin/create', [])).toEqual(['access'])
        expect(resolveLogTypes('GET', 200, true, '/logs', [])).toEqual(['access'])
        expect(resolveLogTypes('GET', 401, false, '/logs', [])).toEqual(['access', 'security'])
        expect(resolveLogTypes('GET', 500, false, '/logs', [])).toEqual(['access', 'error'])
        expect(resolveLogTypes('POST', 200, true, '/logs', ['/logs'])).toEqual(['access'])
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
