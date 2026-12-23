/**
 * 守卫判定纯逻辑测试：覆盖认证优先、精确权限匹配。
 * 复用约定：只测无副作用判定函数，不触发 loader 与网络。
 * 关键约束：未认证必须返回 login，不得因权限键存在而误放行；不识别通配符，与服务端口径一致。
 */
import { describe, expect, it } from 'vitest'
import { decideGuard, hasPermission } from '../apps/src/auth/guards.logic'

describe('hasPermission', () => {
    it('精确匹配权限码时放行', () => {
        expect(hasPermission(['options:read'], 'options:read')).toBe(true)
    })

    it('缺少权限码时拒绝', () => {
        expect(hasPermission(['options:read'], 'options:update')).toBe(false)
    })

    it('通配符不再视为授权，与服务端精确匹配一致', () => {
        expect(hasPermission(['*'], 'any:action')).toBe(false)
    })
})

describe('decideGuard', () => {
    it('未认证且无权限要求时跳登录', () => {
        expect(decideGuard(false, [], null)).toBe('login')
    })

    it('已认证且无权限要求时放行', () => {
        expect(decideGuard(true, [], null)).toBe('allow')
    })

    it('已认证且具备权限时放行', () => {
        expect(decideGuard(true, ['options:read'], 'options:read')).toBe('allow')
    })

    it('已认证但缺少权限时跳 403', () => {
        expect(decideGuard(true, ['options:read'], 'options:update')).toBe('forbidden')
    })

    it('未认证即使持有权限键仍跳登录', () => {
        expect(decideGuard(false, ['options:read'], 'options:read')).toBe('login')
    })
})
