/**
 * 媒体文件特征校验：魔数真实类型判定、文件尾完整性与文件名消毒纯函数。
 * 复用约定：供上传 L1 前置预检与 L3 服务端权威核验共用，不依赖 SDK 或框架。
 * 关键约束：仅认 5 类光栅图片与 3 类视频魔数；图片文件尾校验阻断截断文件；消毒后文件名仅用于展示，不参与对象路径。
 */

/** 根据前 32 字节魔数判定真实图片 MIME；不命中白名单返回 null */
export function detectImageMimeFromMagic(head: Uint8Array): string | null {
    if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg'
    if (head.length >= 8 && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47
        && head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a) return 'image/png'
    if (head.length >= 4 && head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x38) return 'image/gif'
    if (head.length >= 2 && head[0] === 0x42 && head[1] === 0x4d) return 'image/bmp'
    if (head.length >= 12 && head[0] === 0x52 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x46
        && head[8] === 0x57 && head[9] === 0x45 && head[10] === 0x42 && head[11] === 0x50) return 'image/webp'
    return null
}

const MP4_FTYP = [0x66, 0x74, 0x79, 0x70] as const
const WEBM_EBML = [0x1a, 0x45, 0xdf, 0xa3] as const
const OGG_SIGNATURE = [0x4f, 0x67, 0x67, 0x53] as const
const THEORA_SIGNATURE = [0x74, 0x68, 0x65, 0x6f, 0x72, 0x61] as const

function startsWith(head: Uint8Array, signature: readonly number[], offset = 0): boolean {
    if (head.length < offset + signature.length) return false
    return signature.every((byte, index) => head[offset + index] === byte)
}

function containsBytes(head: Uint8Array, signature: readonly number[]): boolean {
    for (let index = 0; index + signature.length <= head.length; index++) {
        if (signature.every((byte, offset) => head[index + offset] === byte)) return true
    }
    return false
}

/** 根据前 32 字节魔数判定真实媒体 MIME（图片与视频）；不命中白名单返回 null */
export function detectMediaMimeFromMagic(head: Uint8Array): string | null {
    const imageMime = detectImageMimeFromMagic(head)
    if (imageMime !== null) return imageMime
    if (startsWith(head, MP4_FTYP, 4)) return 'video/mp4'
    if (startsWith(head, WEBM_EBML)) return 'video/webm'
    if (startsWith(head, OGG_SIGNATURE) && containsBytes(head, THEORA_SIGNATURE)) return 'video/ogg'
    return null
}

/** 校验文件尾完整性：图片按 EOI/IEND/GIF 结束符与 RIFF 长度，视频容器由头魔数保证 */
export function isValidMediaTail(mimeType: string, tail: Uint8Array): boolean {
    if (mimeType.startsWith('video/')) return true
    return isValidImageTail(mimeType, tail)
}

/** 校验图片文件尾完整性：JPEG EOI、PNG IEND、GIF 结束符；BMP/WebP 由头与 RIFF 长度保证 */
export function isValidImageTail(mimeType: string, tail: Uint8Array): boolean {
    if (tail.length < 8) return false
    if (mimeType === 'image/jpeg') return tail[tail.length - 2] === 0xff && tail[tail.length - 1] === 0xd9
    if (mimeType === 'image/png') {
        return tail[tail.length - 8] === 0x49 && tail[tail.length - 7] === 0x45
            && tail[tail.length - 6] === 0x4e && tail[tail.length - 5] === 0x44
    }
    if (mimeType === 'image/gif') return tail[tail.length - 1] === 0x3b
    return mimeType === 'image/bmp' || mimeType === 'image/webp'
}

/** 校验 WebP RIFF 声明长度与实际对象长度一致，防止尾部截断 */
export function isValidWebpRiffSize(head: Uint8Array, sizeBytes: number): boolean {
    if (head.length < 12) return false
    const declared = (head[4] ?? 0) | ((head[5] ?? 0) << 8) | ((head[6] ?? 0) << 16) | ((head[7] ?? 0) << 24)
    return declared + 8 === sizeBytes
}

function hasControlChar(char: string): boolean {
    const code = char.codePointAt(0) ?? 0
    return code <= 0x1f || code === 0x7f
}

/** 消毒文件名：仅用于展示标题，移除路径分隔符、控制字符与危险字符 */
export function sanitizeFileName(name: string): string {
    return Array.from(name.normalize('NFKC'))
        .map((char) => (/[<>:"/\\|?*]/u.test(char) || hasControlChar(char) ? '_' : char))
        .join('')
        .replace(/\s+/gu, ' ')
        .trim()
        .slice(0, 200)
}
