/**
 * API 安全响应头基线与链路响应头：在框架默认安全头之上补齐 Permissions-Policy、HSTS preload 与 CSP frame-ancestors。
 * 复用约定：以 cloudfunctionone 的 DEFAULT_SECURITY_HEADERS 为基线扩展，所有 HTTP 云函数在 defineFunction 中统一注入；
 * 关键约束：框架按整套替换安全头，本常量必须保留基线全部安全项；X-Request-Id 只回写服务端生成的 requestId。
 */
import { DEFAULT_SECURITY_HEADERS, type ResponseHeaderValue } from 'cloudfunctionone/runtime/middleware'

/** API 响应安全头基线：禁用资源加载、禁止嵌入，并显式关闭设备权限 */
export const API_SECURITY_HEADERS: Readonly<Record<string, string>> = {
    ...DEFAULT_SECURITY_HEADERS,
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Strict-Transport-Security': 'max-age=63072000; includeSubDomains; preload',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
}

/** 附加 X-Request-Id 响应头：与响应包络中的 requestId 保持一致，便于链路排查 */
export function withRequestIdHeader<TResult, TScope extends { readonly requestId: string }>(
    _result: TResult,
    scope: TScope,
): Readonly<Record<string, ResponseHeaderValue>> {
    return { 'X-Request-Id': scope.requestId }
}
