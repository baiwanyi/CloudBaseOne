/**
 * OAuth 桥接逻辑单测：覆盖回调参数判定、安全跳转与上下文只读一次。
 * 复用约定：只测纯函数与内存 Storage，不依赖 React 与 SDK 实例。
 * 关键约束：开放重定向目标被拒绝；上下文读取后即清除，防重复换票。
 */
import { describe, expect, it } from 'vitest'
import {
    hasOAuthCallback,
    safeRedirectTarget,
    saveOAuthContext,
    takeOAuthContext,
} from '../apps/src/auth/oauth-bridge.logic'

class MemoryStorage implements Storage {
    private readonly data = new Map<string, string>()

    get length(): number {
        return this.data.size
    }

    clear(): void {
        this.data.clear()
    }

    getItem(key: string): string | null {
        return this.data.get(key) ?? null
    }

    key(index: number): string | null {
        return [...this.data.keys()][index] ?? null
    }

    removeItem(key: string): void {
        this.data.delete(key)
    }

    setItem(key: string, value: string): void {
        this.data.set(key, value)
    }
}

describe('hasOAuthCallback', () => {
    it('code 与 state 同时存在时判定为回调', () => {
        expect(hasOAuthCallback('?code=abc&state=prd-google-x')).toBe(true)
    })

    it('缺少任一参数时判定为非回调', () => {
        expect(hasOAuthCallback('?code=abc')).toBe(false)
        expect(hasOAuthCallback('?state=xyz')).toBe(false)
        expect(hasOAuthCallback('')).toBe(false)
    })
})

describe('safeRedirectTarget', () => {
    it('接受站内绝对路径', () => {
        expect(safeRedirectTarget('/dashboard?tab=1')).toBe('/dashboard?tab=1')
    })

    it('拒绝协议相对地址、反斜杠绕过与相对路径', () => {
        expect(safeRedirectTarget('//evil.com')).toBe('/')
        expect(safeRedirectTarget('/\\evil.com')).toBe('/')
        expect(safeRedirectTarget('/dashboard\r\nLocation: https://evil.com')).toBe('/')
        expect(safeRedirectTarget('https://evil.com')).toBe('/')
        expect(safeRedirectTarget('dashboard')).toBe('/')
        expect(safeRedirectTarget(null)).toBe('/')
    })
})

describe('OAuth 上下文读写', () => {
    it('保存后可读出，且读取后即清除', () => {
        const storage = new MemoryStorage()
        saveOAuthContext(storage, 'google', '/dashboard')
        expect(takeOAuthContext(storage)).toEqual({ provider: 'google', redirectTo: '/dashboard' })
        expect(takeOAuthContext(storage)).toBeNull()
    })

    it('跳转目标在读取时经过安全校验', () => {
        const storage = new MemoryStorage()
        saveOAuthContext(storage, 'github', '//evil.com')
        expect(takeOAuthContext(storage)?.redirectTo).toBe('/')
    })

    it('非法 JSON 返回 null', () => {
        const storage = new MemoryStorage()
        storage.setItem('cloudbaseone_oauth_context', 'not-json')
        expect(takeOAuthContext(storage)).toBeNull()
    })
})
