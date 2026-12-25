/**
 * 网关令牌核验解析测试：覆盖 /auth/v1/user/me 响应白名单字段与 uid 一致性校验。
 * 复用约定：只测纯解析函数，不发起网络请求。
 * 关键约束：响应 uid 与解码 uid 不一致、缺失或非对象一律返回 null（fail-closed）。
 */
import { describe, expect, it } from 'vitest'
import { parseGatewayUser } from '../cloudfunctions/auth/lib/admin-verifier'

describe('parseGatewayUser', () => {
    it('解析 sub/user_id 并提取白名单资料', () => {
        expect(
            parseGatewayUser(
                {
                    sub: 'uid-1',
                    user_id: 'uid-1',
                    email: 'a@b.com',
                    name: '张三',
                    username: 'zhangsan',
                    picture: 'https://x/a.png',
                },
                'uid-1',
            ),
        ).toEqual({ email: 'a@b.com', nickname: '张三', avatar: 'https://x/a.png', passwordChangedAt: null })
    })

    it('缺少 name 时依次回退 nickname / username', () => {
        expect(parseGatewayUser({ sub: 'uid-1', username: 'zhangsan' }, 'uid-1')).toEqual({
            email: '',
            nickname: 'zhangsan',
            avatar: '',
            passwordChangedAt: null,
        })
    })

    it('仅解析 password_changed_at，不使用 updated_at 兜底', () => {
        expect(
            parseGatewayUser({ sub: 'uid-1', password_changed_at: '2026-12-23T11:00:00.000Z' }, 'uid-1')
                ?.passwordChangedAt,
        ).toBe(Date.parse('2026-12-23T11:00:00.000Z'))
        expect(parseGatewayUser({ sub: 'uid-1', password_changed_at: 1800000000 }, 'uid-1')?.passwordChangedAt).toBe(
            1800000000 * 1000,
        )
        expect(
            parseGatewayUser(
                {
                    sub: 'uid-1',
                    updated_at: '2026-12-23T10:00:00.000Z',
                },
                'uid-1',
            )?.passwordChangedAt,
        ).toBeNull()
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
