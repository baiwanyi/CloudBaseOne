/**
 * 登录 uid 解析测试：覆盖 SDK 转换后的 id、原始 uid/user_id/sub/open_id 与嵌套 user_metadata.uid。
 * 复用约定：只测纯函数，不挂载 React 与 SDK 实例。
 * 关键约束：非字符串或空字符串字段被忽略；全部缺失时返回空串。
 */
import { describe, expect, it } from 'vitest'
import { resolveUid } from './useLogin'

describe('resolveUid', () => {
    it('识别 SDK 转换后的用户 id', () => {
        expect(resolveUid({ id: 'uid-from-id' })).toBe('uid-from-id')
    })

    it('识别原始响应字段 uid / user_id / sub / open_id', () => {
        expect(resolveUid({ uid: 'u1' })).toBe('u1')
        expect(resolveUid({ user_id: 'u2' })).toBe('u2')
        expect(resolveUid({ sub: 'u3' })).toBe('u3')
        expect(resolveUid({ open_id: 'u4' })).toBe('u4')
    })

    it('回退读取 user_metadata.uid', () => {
        expect(resolveUid({ user_metadata: { uid: 'meta-uid' } })).toBe('meta-uid')
    })

    it('顶层优先于 user_metadata，且忽略空值与非字符串', () => {
        expect(resolveUid({ id: 'top', user_metadata: { uid: 'meta' } })).toBe('top')
        expect(resolveUid({ id: '', user_metadata: { uid: 'meta' } })).toBe('meta')
        expect(resolveUid({ id: 123, user_metadata: { uid: '' } })).toBe('')
    })

    it('非对象与空对象返回空串', () => {
        expect(resolveUid(null)).toBe('')
        expect(resolveUid('user')).toBe('')
        expect(resolveUid({})).toBe('')
    })
})
