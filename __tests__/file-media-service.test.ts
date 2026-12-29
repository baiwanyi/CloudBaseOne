/**
 * 文件服务端上传辅助测试：校验内容寻址路径、长期公开链接与登记一致性守卫。
 * 复用约定：直接调用 cloudfunctions/service/lib/media 的纯函数，不连接云存储与数据库。
 * 关键约束：公开链接必须含桶名段；域名缺失或非法时拒绝生成；摘要与存储路径必须按内容寻址规则一致。
 */
import { describe, expect, it } from 'vitest'
import {
    assertUploadKeyMatches,
    assertUploadedPath,
    buildMediaUrl,
    buildUploadKey,
    extOf,
} from '../cloudfunctions/service/lib/media'

const MD5 = '0123456789abcdef0123456789abcdef'

describe('文件上传辅助', () => {
    it('内容寻址路径按租户与摘要二级分桶', () => {
        expect(buildUploadKey(1, MD5, 'png')).toBe(`uploads/1/01/${MD5}.png`)
        expect(extOf(`uploads/1/01/${MD5}.png`)).toBe('png')
    })

    it('长期公开链接含桶名段', () => {
        expect(buildMediaUrl('https://cdn.example.com', 'cbos', 'uploads/1/01/aaa.png')).toBe(
            'https://cdn.example.com/cbos/uploads/1/01/aaa.png',
        )
    })

    it('域名缺失或协议非法时拒绝生成链接', () => {
        expect(() => buildMediaUrl(null, 'cbos', 'uploads/1/01/aaa.png')).toThrow()
        expect(() => buildMediaUrl('ftp://cdn.example.com', 'cbos', 'uploads/1/01/aaa.png')).toThrow()
    })

    it('登记路径须位于租户上传前缀内且扩展名在白名单内', () => {
        expect(assertUploadedPath(1, 'uploads/1/01/aaa.png')).toBe('image/png')
        expect(() => assertUploadedPath(1, 'uploads/2/01/aaa.png')).toThrow()
        expect(() => assertUploadedPath(1, 'uploads/1/01/aaa.exe')).toThrow()
    })

    it('登记摘要与存储路径不一致时拒绝登记', () => {
        const key = buildUploadKey(1, MD5, 'png')
        expect(() => assertUploadKeyMatches(1, key, MD5)).not.toThrow()
        expect(() => assertUploadKeyMatches(1, key, MD5.toUpperCase())).not.toThrow()
        expect(() => assertUploadKeyMatches(1, key, 'f'.repeat(32))).toThrow()
        expect(() => assertUploadKeyMatches(1, 'uploads/1/01/other.png', MD5)).toThrow()
    })
})
