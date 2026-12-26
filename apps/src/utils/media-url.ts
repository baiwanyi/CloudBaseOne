/**
 * 媒体长期链接工具：按 VITE_FILE_DOMAIN 组装公开 CDN 地址并校验域名合法性。
 * 复用约定：消费方统一经 @apps/utils 导入，与服务端 buildMediaUrl 口径一致。
 * 关键约束：环境变量缺失或协议非法时禁止伪造链接或回退短期签名链接。
 */
import { assertPathInPrefix } from 'cloudsdkone'
import { DEFAULT_TENANT_ID } from '@packages/contracts'

/** 读取并校验 VITE_FILE_DOMAIN 的 origin 与路径前缀 */
function resolveCdnOrigin(): string {
    const raw = import.meta.env['VITE_FILE_DOMAIN']
    if (typeof raw !== 'string' || raw.trim().length === 0) {
        throw new Error('未配置 VITE_FILE_DOMAIN，无法生成媒体长期链接')
    }
    let parsed: URL
    try {
        parsed = new URL(raw)
    } catch {
        throw new Error('VITE_FILE_DOMAIN 不是合法地址')
    }
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        throw new Error('VITE_FILE_DOMAIN 仅支持 http/https 协议')
    }
    return `${parsed.origin}${parsed.pathname.replace(/\/+$/u, '')}`
}

/** 由 fileKey 构造长期 CDN 链接；fileKey 必须位于租户前缀内 */
export function getMediaUrl(fileKey: string): string {
    assertPathInPrefix(fileKey, String(DEFAULT_TENANT_ID))
    return `${resolveCdnOrigin()}/${fileKey}`
}

/** 由文件服务存储路径（uploads/{tenant}/...）构造长期 CDN 链接；路径必须位于当前租户上传前缀内 */
export function getUploadFileUrl(storagePath: string): string {
    assertPathInPrefix(storagePath, `uploads/${DEFAULT_TENANT_ID}`)
    return `${resolveCdnOrigin()}/${storagePath}`
}
