/**
 * 最小 ZIP 解包：基于 Node 内置 zlib 解析 store/deflate 条目，供模板包与页面包校验。
 * 复用约定：不引入第三方解压库；路径、符号链接与压缩比校验由 package-guard 统一执行。
 * 关键约束：仅解析中央目录声明的条目，拒绝加密、未知压缩方式与超过上限的解压结果。
 */
import { inflateRawSync } from 'node:zlib'
import { ContentRequestError } from '../response'

export interface ZipEntry {
    readonly path: string
    readonly data: Uint8Array
    readonly isDirectory: boolean
    readonly externalAttributes: number
}

const EOCD_SIGNATURE = 0x06054b50
const CD_SIGNATURE = 0x02014b50
const LOCAL_SIGNATURE = 0x04034b50

function readU16(bytes: Uint8Array, offset: number): number {
    return ((bytes[offset] ?? 0) | ((bytes[offset + 1] ?? 0) << 8)) >>> 0
}

function readU32(bytes: Uint8Array, offset: number): number {
    return (
        (bytes[offset] ?? 0) |
        ((bytes[offset + 1] ?? 0) << 8) |
        ((bytes[offset + 2] ?? 0) << 16) |
        ((bytes[offset + 3] ?? 0) << 24)
    ) >>> 0
}

function fail(message: string): never {
    throw new ContentRequestError(400, 'SITE_PACKAGE_INVALID', message)
}

/** 从 ZIP 字节中读取全部文件条目 */
export function extractZip(bytes: Uint8Array, maxFileBytes: number, maxTotalBytes: number): ZipEntry[] {
    if (bytes.length < 22) fail('压缩包内容不完整')
    let eocd = -1
    for (let pos = bytes.length - 22; pos >= Math.max(0, bytes.length - 65557); pos -= 1) {
        if (readU32(bytes, pos) === EOCD_SIGNATURE) {
            eocd = pos
            break
        }
    }
    if (eocd < 0) fail('缺少压缩包中央目录结束标记')
    const entryCount = readU16(bytes, eocd + 10)
    const cdOffset = readU32(bytes, eocd + 16)
    if (cdOffset + entryCount * 46 > bytes.length) fail('压缩包中央目录越界')

    const entries: ZipEntry[] = []
    let total = 0
    let cursor = cdOffset
    for (let index = 0; index < entryCount; index += 1) {
        if (readU32(bytes, cursor) !== CD_SIGNATURE) fail('压缩包中央目录损坏')
        const flags = readU16(bytes, cursor + 8)
        const method = readU16(bytes, cursor + 10)
        const compressedSize = readU32(bytes, cursor + 20)
        const uncompressedSize = readU32(bytes, cursor + 24)
        const nameLength = readU16(bytes, cursor + 28)
        const extraLength = readU16(bytes, cursor + 30)
        const commentLength = readU16(bytes, cursor + 32)
        const externalAttributes = readU32(bytes, cursor + 38)
        const localOffset = readU32(bytes, cursor + 42)
        const nameStart = cursor + 46
        const nameEnd = nameStart + nameLength
        if (nameEnd > bytes.length) fail('压缩包文件名越界')
        const path = new TextDecoder('utf-8').decode(bytes.subarray(nameStart, nameEnd))
        cursor = nameEnd + extraLength + commentLength

        if ((flags & 0x1) !== 0) fail('不支持加密压缩包')
        if (method !== 0 && method !== 8) fail('不支持的压缩包压缩方式')
        if (uncompressedSize > maxFileBytes) fail('压缩包内单文件超过大小上限')
        total += uncompressedSize
        if (total > maxTotalBytes) fail('压缩包解压总量超过上限')
        if (path.endsWith('/')) {
            entries.push({ path, data: new Uint8Array(0), isDirectory: true, externalAttributes })
            continue
        }
        if (readU32(bytes, localOffset) !== LOCAL_SIGNATURE) fail('压缩包本地文件头损坏')
        const localNameLength = readU16(bytes, localOffset + 26)
        const localExtraLength = readU16(bytes, localOffset + 28)
        const dataStart = localOffset + 30 + localNameLength + localExtraLength
        const dataEnd = dataStart + compressedSize
        if (dataEnd > bytes.length) fail('压缩包条目数据越界')
        const raw = bytes.subarray(dataStart, dataEnd)
        const data = method === 0 ? raw : inflateRawSync(raw)
        if (data.length !== uncompressedSize) fail('压缩包条目解压大小不匹配')
        entries.push({ path, data: new Uint8Array(data), isDirectory: false, externalAttributes })
    }
    return entries
}
