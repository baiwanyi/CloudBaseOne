/**
 * 浏览器端 MD5 摘要：供媒体 presign 内容寻址使用，不依赖 Node crypto 与第三方库。
 * 复用约定：纯函数，输入 UTF-8 字符串或 Uint8Array，输出 32 位小写十六进制。
 * 关键约束：仅用于 fileKey 去重与路径生成，不用于密码存储或安全签名。
 */
const SHIFTS = [
    7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
    5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
    4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
    6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
]

const TABLE = Uint32Array.from({ length: 64 }, (_, index) => Math.floor(Math.abs(Math.sin(index + 1)) * 0x100000000) >>> 0)

function toBytes(input: string | Uint8Array): Uint8Array {
    return typeof input === 'string' ? new TextEncoder().encode(input) : input
}

function leftRotate(value: number, bits: number): number {
    return ((value << bits) | (value >>> (32 - bits))) >>> 0
}

/** 计算 MD5 并返回 32 位小写十六进制摘要 */
export function md5Hex(input: string | Uint8Array): string {
    const bytes = toBytes(input)
    const bitLength = bytes.length * 8
    const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64
    const padded = new Uint8Array(paddedLength)
    padded.set(bytes)
    padded[bytes.length] = 0x80
    const view = new DataView(padded.buffer)
    view.setUint32(paddedLength - 8, bitLength >>> 0, true)
    view.setUint32(paddedLength - 4, Math.floor(bitLength / 0x100000000) >>> 0, true)

    let a0 = 0x67452301
    let b0 = 0xefcdab89
    let c0 = 0x98badcfe
    let d0 = 0x10325476

    for (let offset = 0; offset < paddedLength; offset += 64) {
        const words = new Uint32Array(16)
        for (let index = 0; index < 16; index++) words[index] = view.getUint32(offset + index * 4, true)
        let a = a0
        let b = b0
        let c = c0
        let d = d0
        for (let index = 0; index < 64; index++) {
            let f: number
            let g: number
            if (index < 16) {
                f = (b & c) | (~b & d)
                g = index
            } else if (index < 32) {
                f = (d & b) | (~d & c)
                g = (5 * index + 1) % 16
            } else if (index < 48) {
                f = b ^ c ^ d
                g = (3 * index + 5) % 16
            } else {
                f = c ^ (b | ~d)
                g = (7 * index) % 16
            }
            const sum = (a + f + TABLE[index] + words[g]) >>> 0
            const rotated = leftRotate(sum, SHIFTS[index])
            a = d
            d = c
            c = b
            b = (b + rotated) >>> 0
        }
        a0 = (a0 + a) >>> 0
        b0 = (b0 + b) >>> 0
        c0 = (c0 + c) >>> 0
        d0 = (d0 + d) >>> 0
    }

    const result = new Uint8Array(16)
    const out = new DataView(result.buffer)
    out.setUint32(0, a0, true)
    out.setUint32(4, b0, true)
    out.setUint32(8, c0, true)
    out.setUint32(12, d0, true)
    return Array.from(result, (byte) => byte.toString(16).padStart(2, '0')).join('')
}
