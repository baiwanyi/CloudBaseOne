/**
 * 系统日志云函数配置测试：校验配置输出包含 SDK 所需的 accessKey 字段。
 * 复用约定：通过环境变量注入并重置模块缓存，不连接数据库。
 * 关键约束：accessKey 必须与 CLOUDBASE_APIKEY 同值，避免会话鉴权与日志读写缺失凭证。
 */
import { beforeAll, describe, expect, it } from 'vitest'
import { getConfig, resetConfigForTest } from '../cloudfunctions/system/lib/config'

beforeAll(() => {
    process.env['CLOUDBASE_ENV_ID'] = 'test-env'
    process.env['CLOUDBASE_APIKEY'] = 'test-api-key-123'
    process.env['CSRF_TOKEN_SECRET'] = 'test-csrf-secret'
    resetConfigForTest()
})

describe('system 云函数配置', () => {
    it('输出 SDK 所需的 accessKey 且与 CLOUDBASE_APIKEY 一致', () => {
        const config = getConfig()
        expect(config.accessKey).toBe('test-api-key-123')
        expect(config.envId).toBe('test-env')
    })
})
