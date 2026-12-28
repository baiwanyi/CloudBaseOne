/**
 * 自定义 API 设置引擎测试：覆盖声明校验、限流自检、统一限流与应用令牌签发/校验。
 * 复用约定：直接调用 @packages/fn 导出的纯函数与工厂，不启动 HTTP 服务或连接数据库。
 * 关键约束：公开端点不得声明权限码；会话端点必须声明权限码；令牌签名常量时间比对且过期即拒绝。
 */
import { describe, expect, it } from 'vitest'
import { API_RATE_PRESETS, OPEN_API_SETTINGS, PUBLIC_API_ENDPOINTS } from '@packages/contracts'
import {
    assertApiSettings,
    createAppKey,
    createAppSecret,
    createSharedRateLimiter,
    defineApiSetting,
    hashAppSecret,
    issueAppToken,
    resolveApiRate,
    verifyAppToken,
} from '@packages/fn'

const firstSetting = OPEN_API_SETTINGS[0]
if (firstSetting === undefined) throw new Error('开放设置清单不能为空')

describe('自定义 API 设置声明', () => {
    it('开放设置全部通过校验并与公开清单一致', () => {
        expect(assertApiSettings(OPEN_API_SETTINGS)).toHaveLength(OPEN_API_SETTINGS.length)
        expect(PUBLIC_API_ENDPOINTS).toHaveLength(OPEN_API_SETTINGS.length)
        for (const endpoint of PUBLIC_API_ENDPOINTS) {
            expect(OPEN_API_SETTINGS.some((item) => `/${item.group}${item.path}` === endpoint.path)).toBe(true)
        }
    })

    it('公开端点声明权限码时拒绝', () => {
        expect(() =>
            defineApiSetting({
                method: 'POST',
                path: '/public/bad',
                group: 'service',
                auth: 'public',
                permission: 'file:manage',
                rateKind: 'public',
                summary: '非法公开端点',
            }),
        ).toThrow('公开端点不得声明权限码')
    })

    it('会话端点缺少权限码时拒绝', () => {
        expect(() =>
            defineApiSetting({
                method: 'POST',
                path: '/admin/bad',
                group: 'service',
                auth: 'session',
                rateKind: 'write',
                summary: '非法会话端点',
            }),
        ).toThrow('会话端点必须声明权限码')
    })

    it('重复端点声明在启动期抛错', () => {
        expect(() => assertApiSettings([firstSetting, firstSetting])).toThrow('端点声明重复')
    })

    it('按档位解析生效限流', () => {
        expect(resolveApiRate(firstSetting)).toEqual(API_RATE_PRESETS.public)
        expect(API_RATE_PRESETS.public.points).toBeGreaterThan(API_RATE_PRESETS.token.points)
    })
})

describe('统一限流工厂', () => {
    it('同一键超过档位上限时抛出注入的限流错误', () => {
        const limiter = createSharedRateLimiter(() => new Error('RATE_LIMITED'))
        const rate = { points: 3, durationSeconds: 60 }
        for (let index = 0; index < 3; index += 1) limiter.take('client:unit', rate)
        expect(() => limiter.take('client:unit', rate)).toThrow('RATE_LIMITED')
        limiter.reset()
        expect(() => limiter.take('client:unit', rate)).not.toThrow()
    })
})

describe('应用凭证与令牌', () => {
    it('生成 appKey 与密钥摘要格式符合数据库约束', () => {
        expect(createAppKey()).toMatch(/^ak_[a-f0-9]{32}$/u)
        expect(createAppSecret()).toMatch(/^[a-f0-9]{64}$/u)
        expect(hashAppSecret('secret')).toMatch(/^[a-f0-9]{64}$/u)
    })

    it('令牌签发后可校验载荷，篡改签名或过期均拒绝', () => {
        const key = 'test-signing-key'
        const token = issueAppToken(key, { appKey: createAppKey(), scopes: ['comment:write'] }, 60)
        const payload = verifyAppToken(key, token)
        expect(payload?.scopes).toEqual(['comment:write'])
        expect(payload?.exp).toBeGreaterThan(Date.now() / 1000)
        expect(verifyAppToken('wrong-key', token)).toBeNull()
        expect(verifyAppToken(key, `${token}x`)).toBeNull()
        const expired = issueAppToken(key, { appKey: createAppKey(), scopes: [] }, -10)
        expect(verifyAppToken(key, expired)).toBeNull()
    })
})
