/**
 * 文件服务端上传辅助测试：校验随机对象路径、长期公开链接与登记路径守卫。
 * 复用约定：直接调用 cloudfunctions/service/lib/media 的纯函数，不连接云存储与数据库。
 * 关键约束：公开链接必须含桶名段；域名缺失或非法时拒绝生成；对象路径为 uploads 下随机 ID 且前两位与目录一致。
 */
import { describe, expect, it } from 'vitest'
import {
    assertUploadedPath,
    buildMediaUrl,
    buildUploadKey,
    extOf,
} from '../cloudfunctions/service/lib/media'

const OBJECT_ID = 'ab0123456789abcdef0123456789abcd'

describe('文件上传辅助', () => {
    it('生成随机对象路径并按对象名前两位分桶', () => {
        const key = buildUploadKey('png')
        expect(key).toMatch(/^uploads\/[0-9a-f]{2}\/[0-9a-f]{32}\.png$/u)
        expect(key.slice(8, 10)).toBe(key.slice(11, 13))
        expect(extOf(key)).toBe('png')
        expect(key).not.toContain('uploads/1')
    })

    it('长期公开链接含桶名段', () => {
        expect(buildMediaUrl('https://cdn.example.com', 'cbos', `uploads/ab/${OBJECT_ID}.png`)).toBe(
            `https://cdn.example.com/cbos/uploads/ab/${OBJECT_ID}.png`,
        )
    })

    it('域名缺失或协议非法时拒绝生成链接', () => {
        expect(() => buildMediaUrl(null, 'cbos', `uploads/ab/${OBJECT_ID}.png`)).toThrow()
        expect(() => buildMediaUrl('ftp://cdn.example.com', 'cbos', `uploads/ab/${OBJECT_ID}.png`)).toThrow()
    })

    it('登记路径须为 uploads 下随机对象路径且扩展名在白名单内', () => {
        expect(assertUploadedPath(`uploads/ab/${OBJECT_ID}.png`)).toBe('image/png')
        expect(() => assertUploadedPath(`uploads/1/${OBJECT_ID}.png`)).toThrow()
        expect(() => assertUploadedPath(`uploads/ab/${'c'.repeat(32)}.png`)).toThrow()
        expect(() => assertUploadedPath(`other/ab/${OBJECT_ID}.png`)).toThrow()
        expect(() => assertUploadedPath(`uploads/ab/${OBJECT_ID}.exe`)).toThrow()
    })
})
