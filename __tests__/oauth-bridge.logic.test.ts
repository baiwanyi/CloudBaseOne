/**
 * OAuth 桥接逻辑单测：覆盖回调参数判定、安全跳转、上下文读写与 state 校验。
 * 复用约定：只测纯函数与内存 Storage，不依赖 React 与 SDK 实例。
 * 关键约束：开放重定向目标被拒绝；上下文在换票成功前保留，由调用方显式清理；state 不一致必须拒绝。
 */
import { describe, expect, it } from 'vitest'
import {
    clearOAuthContext,
    extractOAuthState,
    hasOAuthCallback,
    isOAuthStateConsistent,
    readOAuthContext,
    safeRedirectTarget,
    saveOAuthContext,
} from '../apps/src/cloudbase/OAuthSessionBridge'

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
    it('保存后可重复读出，显式清理后返回 null', () => {
        const storage = new MemoryStorage()
        saveOAuthContext(storage, 'google', '/dashboard', 'state-1')
        expect(readOAuthContext(storage)).toEqual({ provider: 'google', redirectTo: '/dashboard', state: 'state-1' })
        expect(readOAuthContext(storage)).toEqual({ provider: 'google', redirectTo: '/dashboard', state: 'state-1' })
        clearOAuthContext(storage)
        expect(readOAuthContext(storage)).toBeNull()
    })

    it('跳转目标在读取时经过安全校验', () => {
        const storage = new MemoryStorage()
        saveOAuthContext(storage, 'github', '//evil.com')
        expect(readOAuthContext(storage)?.redirectTo).toBe('/')
    })

    it('非法 JSON 返回 null', () => {
        const storage = new MemoryStorage()
        storage.setItem('cloudbaseone_oauth_context', 'not-json')
        expect(readOAuthContext(storage)).toBeNull()
    })
})

describe('OAuth state 校验', () => {
    it('从跳转 URL 中提取 state，缺失或非法返回 null', () => {
        expect(extractOAuthState('https://provider.example/oauth?client_id=x&state=abc')).toBe('abc')
        expect(extractOAuthState('https://provider.example/oauth?client_id=x')).toBeNull()
        expect(extractOAuthState('not-a-url')).toBeNull()
    })

    it('保存的 state 与回调不一致时拒绝，未保存时交由 SDK 校验', () => {
        expect(isOAuthStateConsistent('abc', 'abc')).toBe(true)
        expect(isOAuthStateConsistent('abc', 'other')).toBe(false)
        expect(isOAuthStateConsistent('abc', null)).toBe(false)
        expect(isOAuthStateConsistent(null, 'anything')).toBe(true)
    })
})
