/**
 * 文件特征校验：魔数真实类型判定、文件尾完整性、ZIP 目录解析与文件名消毒纯函数。
 * 复用约定：供上传 L1 前置预检与 L3 服务端权威核验共用，不依赖 SDK 或框架。
 * 公共出口仅限 detectUploadMimeFromMagic、isValidUploadTail、isValidWebpRiffSize 与 sanitizeFileName。
 * 关键约束：媒体仅认 5 类光栅图片与 3 类视频；文档仅认 PDF、OLE 与 OOXML（校验 ZIP 目录含对应主文档）；
 *           图片文件尾校验阻断截断文件；消毒后文件名仅用于展示，不参与对象路径。
 */

/** 根据前 32 字节魔数判定真实图片 MIME；不命中白名单返回 null */
function detectImageMimeFromMagic(head: Uint8Array): string | null {
    if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg'
    if (
        head.length >= 8 &&
        head[0] === 0x89 &&
        head[1] === 0x50 &&
        head[2] === 0x4e &&
        head[3] === 0x47 &&
        head[4] === 0x0d &&
        head[5] === 0x0a &&
        head[6] === 0x1a &&
        head[7] === 0x0a
    )
        return 'image/png'
    if (head.length >= 4 && head[0] === 0x47 && head[1] === 0x49 && head[2] === 0x46 && head[3] === 0x38)
        return 'image/gif'
    if (head.length >= 2 && head[0] === 0x42 && head[1] === 0x4d) return 'image/bmp'
    if (
        head.length >= 12 &&
        head[0] === 0x52 &&
        head[1] === 0x49 &&
        head[2] === 0x46 &&
        head[3] === 0x46 &&
        head[8] === 0x57 &&
        head[9] === 0x45 &&
        head[10] === 0x42 &&
        head[11] === 0x50
    )
        return 'image/webp'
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
function detectMediaMimeFromMagic(head: Uint8Array): string | null {
    const imageMime = detectImageMimeFromMagic(head)
    if (imageMime !== null) return imageMime
    if (startsWith(head, MP4_FTYP, 4)) return 'video/mp4'
    if (startsWith(head, WEBM_EBML)) return 'video/webm'
    if (startsWith(head, OGG_SIGNATURE) && containsBytes(head, THEORA_SIGNATURE)) return 'video/ogg'
    return null
}

/** 校验文件尾完整性：图片按 EOI/IEND/GIF 结束符与 RIFF 长度，视频容器由头魔数保证 */
function isValidMediaTail(mimeType: string, tail: Uint8Array): boolean {
    if (mimeType.startsWith('video/')) return true
    return isValidImageTail(mimeType, tail)
}

/** 校验图片文件尾完整性：JPEG EOI、PNG IEND、GIF 结束符；BMP/WebP 由头与 RIFF 长度保证 */
function isValidImageTail(mimeType: string, tail: Uint8Array): boolean {
    if (tail.length < 8) return false
    if (mimeType === 'image/jpeg') return tail[tail.length - 2] === 0xff && tail[tail.length - 1] === 0xd9
    if (mimeType === 'image/png') {
        return (
            tail[tail.length - 8] === 0x49 &&
            tail[tail.length - 7] === 0x45 &&
            tail[tail.length - 6] === 0x4e &&
            tail[tail.length - 5] === 0x44
        )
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

const PDF_HEAD = [0x25, 0x50, 0x44, 0x46, 0x2d] as const
const OLE_HEAD = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1] as const
const ZIP_LOCAL = [0x50, 0x4b, 0x03, 0x04] as const
const ZIP_EOCD = [0x50, 0x4b, 0x05, 0x06] as const
const ZIP_CENTRAL = 0x02014b50
const PDF_EOF = [0x25, 0x25, 0x45, 0x4f, 0x46] as const

const OLE_MIME_BY_EXT: Readonly<Record<string, string>> = {
    doc: 'application/msword',
    xls: 'application/vnd.ms-excel',
    ppt: 'application/vnd.ms-powerpoint',
}

const OOXML_RULES: Readonly<Record<string, { mime: string; folder: string }>> = {
    docx: { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', folder: 'word/' },
    xlsx: { mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', folder: 'xl/' },
    pptx: { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', folder: 'ppt/' },
}

function readUint16(bytes: Uint8Array, offset: number): number {
    return (bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8)
}

function readUint32(bytes: Uint8Array, offset: number): number {
    return (
        ((bytes[offset] ?? 0) |
            ((bytes[offset + 1] ?? 0) << 8) |
            ((bytes[offset + 2] ?? 0) << 16) |
            ((bytes[offset + 3] ?? 0) << 24)) >>>
        0
    )
}

/** 解析 ZIP 中央目录条目名；非 ZIP、越界或超大条目数返回 null */
function listZipEntries(bytes: Uint8Array): string[] | null {
    if (bytes.length < 22) return null
    const minEocd = Math.max(0, bytes.length - 22 - 65535)
    let eocd = -1
    for (let index = bytes.length - 22; index >= minEocd; index--) {
        if (startsWith(bytes, ZIP_EOCD, index)) {
            eocd = index
            break
        }
    }
    if (eocd < 0) return null
    const entryCount = readUint16(bytes, eocd + 10)
    const dirSize = readUint32(bytes, eocd + 12)
    const dirOffset = readUint32(bytes, eocd + 16)
    if (entryCount === 0 || entryCount > 5000 || dirOffset + dirSize > bytes.length) return null
    const decoder = new TextDecoder('utf-8')
    const entries: string[] = []
    let cursor = dirOffset
    for (let index = 0; index < entryCount; index++) {
        if (cursor + 46 > bytes.length || readUint32(bytes, cursor) !== ZIP_CENTRAL) return null
        const nameLength = readUint16(bytes, cursor + 28)
        const extraLength = readUint16(bytes, cursor + 30)
        const commentLength = readUint16(bytes, cursor + 32)
        const nameStart = cursor + 46
        const nameEnd = nameStart + nameLength
        if (nameEnd > bytes.length) return null
        entries.push(decoder.decode(bytes.subarray(nameStart, nameEnd)))
        cursor = nameEnd + extraLength + commentLength
    }
    return entries
}

function isValidOoxml(extension: string, bytes: Uint8Array): boolean {
    const rule = OOXML_RULES[extension]
    if (rule === undefined) return false
    const entries = listZipEntries(bytes)
    if (entries === null) return false
    if (entries.some((name) => name.startsWith('/') || name.split('/').includes('..'))) return false
    return entries.includes('[Content_Types].xml') && entries.some((name) => name.startsWith(rule.folder))
}

/**
 * 依据魔数、扩展名与完整字节判定真实上传 MIME；不命中白名单返回 null。
 * OOXML 需要传入完整字节以校验 ZIP 中央目录；未传字节时拒绝识别 OOXML。
 */
export function detectUploadMimeFromMagic(head: Uint8Array, extension: string, bytes?: Uint8Array): string | null {
    const ext = extension.toLowerCase()
    const media = detectMediaMimeFromMagic(head)
    if (media !== null) return media
    if (ext === 'pdf' && startsWith(head, PDF_HEAD)) return 'application/pdf'
    if (OLE_MIME_BY_EXT[ext] !== undefined && startsWith(head, OLE_HEAD)) return OLE_MIME_BY_EXT[ext] ?? null
    const ooxml = OOXML_RULES[ext]
    if (ooxml !== undefined && startsWith(head, ZIP_LOCAL) && bytes !== undefined && isValidOoxml(ext, bytes)) {
        return ooxml.mime
    }
    return null
}

/** 校验上传文件尾完整性：媒体沿用媒体规则，PDF 需含 %%EOF，OOXML 复用 ZIP 目录解析，OLE 无固定尾部 */
export function isValidUploadTail(mimeType: string, tail: Uint8Array, bytes?: Uint8Array): boolean {
    if (mimeType.startsWith('image/') || mimeType.startsWith('video/')) return isValidMediaTail(mimeType, tail)
    if (mimeType === 'application/pdf') return containsBytes(tail, PDF_EOF)
    if (
        mimeType === 'application/msword' ||
        mimeType === 'application/vnd.ms-excel' ||
        mimeType === 'application/vnd.ms-powerpoint'
    )
        return true
    if (bytes !== undefined) return listZipEntries(bytes) !== null
    return containsBytes(tail, ZIP_EOCD)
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
