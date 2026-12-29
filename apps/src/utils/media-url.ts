/**
 * 媒体长期链接工具：按 VITE_FILE_DOMAIN 与云存储桶名组装公开访问地址并校验域名合法性。
 * 复用约定：消费方统一经 @apps/utils 导入；桶名经 @apps/cloudbase/config 读取，与服务端 buildMediaUrl 口径一致。
 * 关键约束：环境变量缺失或协议非法时禁止伪造链接或回退短期签名链接；公开地址必须含桶名段，否则源站拒绝匿名访问；对象路径位于 uploads 前缀内。
 */
import { assertPathInPrefix } from 'cloudsdkone'
import { readMediaStorageBucket } from '@apps/cloudbase/config'

/** 上传对象根目录前缀：与服务端对象路径生成保持一致 */
const UPLOAD_PREFIX = 'uploads'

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

/** 由存储路径构造长期 CDN 链接；路径必须位于 uploads 前缀内 */
export function getUploadFileUrl(storagePath: string): string {
    assertPathInPrefix(storagePath, UPLOAD_PREFIX)
    return `${resolveCdnOrigin()}/${readMediaStorageBucket()}/${storagePath}`
}

/** 由存储路径构造长期 CDN 链接；口径与 getUploadFileUrl 一致 */
export function getMediaUrl(storagePath: string): string {
    return getUploadFileUrl(storagePath)
}
