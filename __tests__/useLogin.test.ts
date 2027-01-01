/**
 * 登录纯逻辑测试：覆盖官方 User 的 uid 解析、zod 校验错误归类与登录模式提交分派。
 * 复用约定：只测纯函数，不挂载 React 与 SDK 实例。
 * 关键约束：按 v3 文档仅识别顶层 id 与 user_metadata.uid；非字符串或空字符串被忽略；校验错误按字段路径归类；提交仅路由到当前模式对应的处理器。
 */
import { describe, expect, it, vi, type Mock } from 'vitest'
import { z } from 'zod'
import { ApiBizError } from '@packages/http'
import {
    dispatchSubmit,
    resolveFailureReportBlock,
    resolveUid,
    toFieldErrors,
} from '../apps/src/pages/Auth/hook/useLoginMutations'

describe('resolveUid', () => {
    it('识别 SDK 转换后的用户 id', () => {
        expect(resolveUid({ id: 'uid-from-id' })).toBe('uid-from-id')
    })

    it('忽略文档 User 类型之外的 uid / user_id / sub / open_id 字段', () => {
        expect(resolveUid({ uid: 'u1' })).toBe('')
        expect(resolveUid({ user_id: 'u2' })).toBe('')
        expect(resolveUid({ sub: 'u3' })).toBe('')
        expect(resolveUid({ open_id: 'u4' })).toBe('')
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

describe('toFieldErrors', () => {
    function issuesOf(input: { email?: string; password?: string }) {
        const schema = z.object({
            email: z.string().trim().pipe(z.email('邮箱格式错误')),
            password: z.string().min(1, '请输入密码'),
        })
        const parsed = schema.safeParse(input)
        return parsed.success ? [] : parsed.error.issues
    }

    it('邮箱格式错误只归到 email 字段', () => {
        const errors = toFieldErrors(issuesOf({ email: 'baiwanyi', password: 'secret' }))
        expect(errors).toEqual({ email: '邮箱格式错误' })
        expect(errors.password).toBeUndefined()
    })

    it('密码为空只归到 password 字段', () => {
        const errors = toFieldErrors(issuesOf({ email: 'a@b.com', password: '' }))
        expect(errors).toEqual({ password: '请输入密码' })
    })

    it('两个字段都错时各自归类', () => {
        const errors = toFieldErrors(issuesOf({ email: 'bad', password: '' }))
        expect(errors).toEqual({ email: '邮箱格式错误', password: '请输入密码' })
    })

    it('无问题时返回空对象', () => {
        expect(toFieldErrors(issuesOf({ email: 'a@b.com', password: 'secret' }))).toEqual({})
    })

    it('手机号格式错误归到 phone 字段', () => {
        const schema = z.object({
            phone: z
                .string()
                .trim()
                .regex(/^1[3-9]\d{9}$/, '请输入正确的手机号'),
            password: z.string().min(1, '请输入手机号和密码'),
        })
        const parsed = schema.safeParse({ phone: '12345', password: '' })
        expect(parsed.success).toBe(false)
        if (parsed.success) return
        expect(toFieldErrors(parsed.error.issues)).toEqual({
            phone: '请输入正确的手机号',
            password: '请输入手机号和密码',
        })
    })
})

describe('resolveFailureReportBlock', () => {
    it('FORBIDDEN 业务错误返回服务端封禁文案', () => {
        expect(resolveFailureReportBlock(new ApiBizError('FORBIDDEN', '登录尝试过多，已被临时封禁'))).toBe(
            '登录尝试过多，已被临时封禁',
        )
    })

    it('FORBIDDEN 业务错误空文案时返回默认提示', () => {
        expect(resolveFailureReportBlock(new ApiBizError('FORBIDDEN', ''))).toBe('auth.error.tooManyLoginAttempts')
    })

    it('非 FORBIDDEN 业务错误与普通异常返回 null', () => {
        expect(resolveFailureReportBlock(new ApiBizError('UNAUTHORIZED', '用户名或密码错误'))).toBeNull()
        expect(resolveFailureReportBlock(new Error('network error'))).toBeNull()
        expect(resolveFailureReportBlock(null)).toBeNull()
    })
})

describe('dispatchSubmit', () => {
    function createHandlers(): {
        password: Mock<() => Promise<void>>
        email: Mock<() => Promise<void>>
        sms: Mock<() => Promise<void>>
    } {
        return {
            password: vi.fn<() => Promise<void>>(async () => {}),
            email: vi.fn<() => Promise<void>>(async () => {}),
            sms: vi.fn<() => Promise<void>>(async () => {}),
        }
    }

    it('password 模式只调用密码提交', async () => {
        const handlers = createHandlers()
        await dispatchSubmit('password', handlers)
        expect(handlers.password).toHaveBeenCalledOnce()
        expect(handlers.email).not.toHaveBeenCalled()
        expect(handlers.sms).not.toHaveBeenCalled()
    })

    it('email 模式只调用邮箱验证码提交', async () => {
        const handlers = createHandlers()
        await dispatchSubmit('email', handlers)
        expect(handlers.email).toHaveBeenCalledOnce()
        expect(handlers.password).not.toHaveBeenCalled()
        expect(handlers.sms).not.toHaveBeenCalled()
    })

    it('sms 模式只调用短信验证码提交', async () => {
        const handlers = createHandlers()
        await dispatchSubmit('sms', handlers)
        expect(handlers.sms).toHaveBeenCalledOnce()
        expect(handlers.password).not.toHaveBeenCalled()
        expect(handlers.email).not.toHaveBeenCalled()
    })
})
