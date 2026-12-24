/**
 * 浏览器端 MD5 摘要测试：覆盖 RFC 1321 标准向量与 UTF-8 多字节输入。
 * 复用约定：直接测 md5Hex 纯函数，不加载浏览器环境。
 * 关键约束：输出恒为 32 位小写十六进制，供 presign 的 md5 正则校验。
 */
import { describe, expect, it } from 'vitest'
import { md5Hex } from '../apps/src/utils/md5'

describe('md5Hex', () => {
    it('符合 RFC 1321 标准向量', () => {
        expect(md5Hex('')).toBe('d41d8cd98f00b204e9800998ecf8427e')
        expect(md5Hex('a')).toBe('0cc175b9c0f1b6a831c399e269772661')
        expect(md5Hex('abc')).toBe('900150983cd24fb0d6963f7d28e17f72')
        expect(md5Hex('message digest')).toBe('f96b697d7cb7938d525a2f31aaf161d0')
        expect(md5Hex('abcdefghijklmnopqrstuvwxyz')).toBe('c3fcd3d76192e4007dfb496cca67e13b')
    })

    it('支持 UTF-8 与 Uint8Array 输入且输出 32 位小写', () => {
        expect(md5Hex('中文')).toMatch(/^[0-9a-f]{32}$/u)
        expect(md5Hex(new TextEncoder().encode('abc'))).toBe('900150983cd24fb0d6963f7d28e17f72')
    })
})
