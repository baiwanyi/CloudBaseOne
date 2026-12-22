/**
 * 网关令牌核验解析测试：覆盖 /auth/v1/user/me 响应白名单字段与 uid 一致性校验。
 * 复用约定：只测纯解析函数，不发起网络请求。
 * 关键约束：响应 uid 与解码 uid 不一致、缺失或非对象一律返回 null（fail-closed）。
 */
import { describe, expect, it } from 'vitest'
import { parseGatewayUser } from '../cloudfunctions/auth/lib/admin-verifier'

describe('parseGatewayUser', () => {
    it('解析 sub/user_id 并提取白名单资料', () => {
        expect(parseGatewayUser({
            sub: 'uid-1',
            user_id: 'uid-1',
            email: 'a@b.com',
            name: '张三',
            username: 'zhangsan',
            picture: 'https://x/a.png',
        }, 'uid-1')).toEqual({ email: 'a@b.com', nickname: '张三', avatar: 'https://x/a.png' })
    })

    it('缺少 name 时依次回退 nickname / username', () => {
        expect(parseGatewayUser({ sub: 'uid-1', username: 'zhangsan' }, 'uid-1')).toEqual({
            email: '',
            nickname: 'zhangsan',
            avatar: '',
        })
    })

    it('uid 不一致或缺失时返回 null', () => {
        expect(parseGatewayUser({ sub: 'other', name: '张三' }, 'uid-1')).toBeNull()
        expect(parseGatewayUser({ name: '张三' }, 'uid-1')).toBeNull()
    })

    it('非对象响应返回 null', () => {
        expect(parseGatewayUser(null, 'uid-1')).toBeNull()
        expect(parseGatewayUser('uid-1', 'uid-1')).toBeNull()
        expect(parseGatewayUser(['uid-1'], 'uid-1')).toBeNull()
    })
})
