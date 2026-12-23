import { describe, expect, it } from 'vitest'
import { normalizeScopeKey, parseRoutePath, redactSensitive, resolveLogTypes } from '@cloudbaseone/fn'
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
        expect(parseRoutePath('PATCH', '/admin/update/42')).toEqual({ module: 'admin', action: 'update', targetId: '42' })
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
