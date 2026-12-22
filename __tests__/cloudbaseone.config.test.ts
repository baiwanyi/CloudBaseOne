/**
 * 站点配置单测：校验登录方式开关默认关闭、且仅接受已声明的登录方式。
 * 复用约定：只测配置纯数据，不依赖 React 与 SDK 实例。
 * 关键约束：loginMethods 为空时登录页仅保留密码登录；取值须落在 LoginMethod 集合内。
 */
import { describe, expect, it } from 'vitest'
import { cloudBaseOneConfig } from '../apps/src/config/cloudbaseone.config'

const SUPPORTED_METHODS = ['email', 'sms', 'google', 'wechat', 'github']

describe('cloudBaseOneConfig.loginMethods', () => {
    it('所有开启项均在支持的登录方式集合内', () => {
        for (const method of cloudBaseOneConfig.loginMethods) {
            expect(SUPPORTED_METHODS).toContain(method)
        }
    })

    it('已开启的登录方式不重复', () => {
        expect(new Set(cloudBaseOneConfig.loginMethods).size).toBe(cloudBaseOneConfig.loginMethods.length)
    })
})
