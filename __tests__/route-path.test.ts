/**
 * 入口路径适配测试：验证网关剥前缀后各路由根能补回 /auth 前缀。
 * 复用约定：直接调用纯函数 readHttpPath，不启 HTTP 服务、不依赖云函数入口。
 * 关键约束：/password 必须与其它路由根同样被识别，避免改密端点线上 404。
 */
import { describe, expect, it } from 'vitest'
import { readHttpPath, withPath } from '../cloudfunctions/auth/route-path'

describe('readHttpPath（入口路径适配）', () => {
    it('补齐被网关剥掉的 /auth 前缀，覆盖全部路由根', () => {
        expect(readHttpPath({ path: '/password' })).toBe('/auth/password')
        expect(readHttpPath({ path: '/session' })).toBe('/auth/session')
        expect(readHttpPath({ path: '/logout' })).toBe('/auth/logout')
        expect(readHttpPath({ path: '/login/failure' })).toBe('/auth/login/failure')
        expect(readHttpPath({ path: '/cloudbase/login' })).toBe('/auth/cloudbase/login')
        expect(readHttpPath({ path: '/admin/users/list' })).toBe('/auth/admin/users/list')
        expect(readHttpPath({ path: '/admin/role' })).toBe('/auth/admin/role')
    })

    it('带查询串的路径先剥离查询串再补前缀', () => {
        expect(readHttpPath({ path: '/password?from=settings' })).toBe('/auth/password')
    })

    it('已带前缀与其它路径不被重复改写', () => {
        expect(readHttpPath({ path: '/auth/password' })).toBe('/auth/password')
        expect(readHttpPath({ path: '/other' })).toBe('/other')
    })

    it('非对象事件或缺 path 时返回根路径', () => {
        expect(readHttpPath(null)).toBe('/')
        expect(readHttpPath({})).toBe('/')
    })

    it('withPath 用规范化路径替换事件 path', () => {
        expect(withPath({ path: '/password', method: 'POST' }, '/auth/password')).toEqual({
            path: '/auth/password',
            method: 'POST',
        })
    })
})
