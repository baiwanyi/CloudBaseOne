/**
 * 注册表单校验测试：覆盖邮箱格式、密码长度与两次输入一致性的输入校验。
 * 复用约定：直接测试 useRegister 导出的纯 zod schema，不渲染组件、不调用 SDK。
 * 关键约束：非法邮箱、过短/过长密码与不一致确认密码必须被拒绝。
 */
import { describe, expect, it } from 'vitest'
import { registerSchema } from '../apps/src/pages/Auth/hook/useRegisterMutations'

describe('registerSchema', () => {
    it('合法邮箱、12-256 位且一致的密码通过', () => {
        expect(
            registerSchema.safeParse({
                email: ' user@example.com ',
                password: 'a'.repeat(12),
                confirmPassword: 'a'.repeat(12),
            }).success,
        ).toBe(true)
    })

    it('非法邮箱、过短/过长密码与不一致确认密码被拒绝', () => {
        expect(
            registerSchema.safeParse({ email: 'bad', password: 'a'.repeat(12), confirmPassword: 'a'.repeat(12) })
                .success,
        ).toBe(false)
        expect(
            registerSchema.safeParse({ email: 'a@b.com', password: 'short', confirmPassword: 'short' }).success,
        ).toBe(false)
        expect(
            registerSchema.safeParse({
                email: 'a@b.com',
                password: 'a'.repeat(257),
                confirmPassword: 'a'.repeat(257),
            }).success,
        ).toBe(false)
        expect(
            registerSchema.safeParse({ email: 'a@b.com', password: 'a'.repeat(12), confirmPassword: 'b'.repeat(12) })
                .success,
        ).toBe(false)
    })
})
