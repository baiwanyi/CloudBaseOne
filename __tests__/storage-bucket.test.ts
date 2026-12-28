/**
 * 云存储桶名配置测试：校验环境变量覆盖、留空回退默认值与前后端读取口径一致。
 * 复用约定：直接调用 @packages/fn 与前端配置的读取函数，不连接云存储。
 * 关键约束：默认桶名为 cbos；空白配置必须回退默认值，不得产出空桶名。
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readMediaStorageBucket } from '../apps/src/cloudbase/config'
import { readStorageBucket } from '../packages/fn/config'

describe('云存储桶名配置', () => {
    afterEach(() => {
        vi.unstubAllEnvs()
    })

    it('服务端未配置或空白时回退默认桶名 cbos', () => {
        expect(readStorageBucket({})).toBe('cbos')
        expect(readStorageBucket({ MEDIA_STORAGE_BUCKET: '   ' })).toBe('cbos')
    })

    it('服务端读取 MEDIA_STORAGE_BUCKET 并去除首尾空白', () => {
        expect(readStorageBucket({ MEDIA_STORAGE_BUCKET: ' custom-bucket ' })).toBe('custom-bucket')
    })

    it('前端读取注入的 MEDIA_STORAGE_BUCKET，缺失或空白时回退默认桶名 cbos', () => {
        vi.stubEnv('MEDIA_STORAGE_BUCKET', '')
        expect(readMediaStorageBucket()).toBe('cbos')
        vi.stubEnv('MEDIA_STORAGE_BUCKET', '   ')
        expect(readMediaStorageBucket()).toBe('cbos')
        vi.stubEnv('MEDIA_STORAGE_BUCKET', ' custom-bucket ')
        expect(readMediaStorageBucket()).toBe('custom-bucket')
    })
})
