/**
 * 设备指纹：采集非敏感浏览器特征并计算 SHA-256 摘要，用于异常登录审计。
 * 复用约定：摘要经 Web Crypto 生成，不可用时回退 FNV-1a；前者输出 64 位十六进制字符，后者输出 16 位（64 位二进制）。
 * 关键约束：原始特征不传输、不落盘；本工具仅生成摘要，不参与前端封禁判定。
 */

/** FNV-1a 64 位回退：用 BigInt 累加，输出 16 位十六进制 */
function fnv1a64(input: string): string {
    const offset = 0xcbf29ce484222325n
    const prime = 0x100000001b3n
    const mask = 0xffffffffffffffffn
    let hash = offset
    for (const char of input) {
        hash = (hash ^ BigInt(char.codePointAt(0) ?? 0)) * prime & mask
    }
    return hash.toString(16).padStart(16, '0')
}

/** 采集浏览器特征并拼成稳定字符串 */
function collectTraits(): string {
    if (typeof window === 'undefined') return ''
    const nav = navigator
    const screenInfo = typeof screen !== 'undefined' ? screen : null
    const traits: Array<string | number | boolean> = [
        nav.userAgent,
        screenInfo?.width ?? 0,
        screenInfo?.height ?? 0,
        screenInfo?.colorDepth ?? 0,
        Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
        nav.language,
        nav.platform,
        nav.hardwareConcurrency ?? 0,
        (nav as Navigator & { deviceMemory?: number }).deviceMemory ?? 0,
        'ontouchstart' in window,
        new Date().getTimezoneOffset(),
    ]
    return traits.join('|||')
}

/** 计算摘要并转为十六进制：优先 Web Crypto SHA-256，不可用时回退 FNV-1a */
async function digestHex(raw: string): Promise<string> {
    if (typeof crypto !== 'undefined' && crypto.subtle !== undefined) {
        const bytes = new TextEncoder().encode(raw)
        const digest = await crypto.subtle.digest('SHA-256', bytes)
        return Array.from(new Uint8Array(digest))
            .map((byte) => byte.toString(16).padStart(2, '0'))
            .join('')
    }
    return fnv1a64(raw)
}

/** 生成设备指纹摘要；采集或摘要失败时返回空串，由调用方决定忽略 */
export async function generateDeviceFingerprint(): Promise<string> {
    try {
        const raw = collectTraits()
        return raw.length === 0 ? '' : await digestHex(raw)
    } catch {
        return ''
    }
}
