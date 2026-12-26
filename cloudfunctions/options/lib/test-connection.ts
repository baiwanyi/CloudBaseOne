/**
 * 配置连接测试：服务端对白名单内公网地址发起 HEAD 连通性探测，返回状态与耗时。
 * 复用约定：网络探测使用 Node 原生 fetch（HEAD、禁重定向、超时中断），地址校验为可单测纯函数。
 * 关键约束：未配置白名单拒绝任何目标；仅 http/https 且禁止凭据；所有解析 IP 必须为公网地址。
 */
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'
import { OptionsRequestError } from './response'

export const TEST_CONNECTION_TIMEOUT_MS = 3000

export interface TestConnectionResult {
    readonly reachable: boolean
    readonly status: number | null
    readonly latencyMs: number
    readonly message: string
}

export type TestConnectionLookup = (hostname: string) => Promise<readonly { address: string }[]>

export type TestConnectionRequest = (url: URL, signal: AbortSignal) => Promise<{ status: number }>

export interface TestConnectionDeps {
    readonly lookup?: TestConnectionLookup
    readonly request?: TestConnectionRequest
}

/** 白名单匹配：精确主机或 . 后缀（匹配子域与后缀根域） */
export function isHostAllowed(hostname: string, allowList: readonly string[]): boolean {
    const host = hostname.toLowerCase()
    return allowList.some((entry) => {
        const item = entry.trim().toLowerCase()
        if (item.length === 0) return false
        if (item.startsWith('.')) return host === item.slice(1) || host.endsWith(item)
        return host === item
    })
}

/** 判断单个 IP 是否非公网地址（私网、回环、链路本地、CGNAT、组播、文档/保留段） */
export function isPrivateAddress(address: string): boolean {
    const value = address.toLowerCase().trim()
    const family = isIP(value)
    if (family === 4) {
        const parts = value.split('.')
        if (parts.length !== 4) return true
        const a = Number(parts[0])
        const b = Number(parts[1])
        const c = Number(parts[2])
        if (a === 0 || a === 10 || a === 127) return true
        if (a === 100 && b >= 64 && b <= 127) return true
        if (a === 169 && b === 254) return true
        if (a === 172 && b >= 16 && b <= 31) return true
        if (a === 192 && b === 168) return true
        if (a === 198 && (b === 18 || b === 19)) return true
        if (a === 192 && b === 0 && (c === 0 || c === 2)) return true
        if (a === 198 && b === 51 && c === 100) return true
        if (a === 203 && b === 0 && c === 113) return true
        return a >= 224
    }
    if (family === 6) {
        if (value === '::' || value === '::1') return true
        if (value.startsWith('::ffff:')) {
            const mapped = value.slice('::ffff:'.length)
            return isIP(mapped) === 4 ? isPrivateAddress(mapped) : true
        }
        if (value.startsWith('2001:db8:')) return true
        const first = Number.parseInt(value.split(':')[0] ?? '', 16)
        if (Number.isNaN(first)) return true
        if ((first & 0xfe00) === 0xfc00) return true
        if ((first & 0xffc0) === 0xfe80) return true
        if ((first & 0xff00) === 0xff00) return true
        return false
    }
    return true
}

function defaultLookup(hostname: string): Promise<readonly { address: string }[]> {
    return lookup(hostname, { all: true, verbatim: true }).then((entries) =>
        entries.map((entry) => ({ address: entry.address })),
    )
}

const defaultRequest: TestConnectionRequest = (url, signal) =>
    fetch(url.toString(), { method: 'HEAD', redirect: 'manual', signal })

/** 校验并探测目标地址：安全拒绝抛 OptionsRequestError，网络失败返回 reachable=false */
export async function testConnectionTarget(
    inputUrl: string,
    allowList: readonly string[] | null,
    deps: TestConnectionDeps = {},
): Promise<TestConnectionResult> {
    const trimmed = inputUrl.trim()
    if (trimmed.length === 0 || trimmed.length > 1024) {
        throw new OptionsRequestError(400, 'INVALID_TARGET', '目标地址长度不合法')
    }
    let url: URL
    try {
        url = new URL(trimmed)
    } catch {
        throw new OptionsRequestError(400, 'INVALID_TARGET', '目标地址不合法')
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
        throw new OptionsRequestError(400, 'INVALID_TARGET', '仅支持 http/https 地址')
    }
    if (url.username.length > 0 || url.password.length > 0) {
        throw new OptionsRequestError(400, 'INVALID_TARGET', '目标地址不允许包含凭据')
    }
    if (allowList === null || allowList.length === 0) {
        throw new OptionsRequestError(400, 'TEST_CONNECTION_DISABLED', '未配置连接测试白名单')
    }
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/gu, '')
    if (!isHostAllowed(host, allowList)) {
        throw new OptionsRequestError(403, 'TARGET_FORBIDDEN', '目标地址不在白名单内')
    }

    let addresses: readonly { address: string }[]
    if (isIP(host) !== 0) {
        addresses = [{ address: host }]
    } else {
        const resolve = deps.lookup ?? defaultLookup
        try {
            addresses = await resolve(host)
        } catch {
            return { reachable: false, status: null, latencyMs: 0, message: '域名解析失败' }
        }
        if (addresses.length === 0) {
            return { reachable: false, status: null, latencyMs: 0, message: '域名解析失败' }
        }
    }
    if (addresses.some((item) => isPrivateAddress(item.address))) {
        throw new OptionsRequestError(403, 'TARGET_FORBIDDEN', '目标地址不是公网地址')
    }

    const request = deps.request ?? defaultRequest
    const started = performance.now()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), TEST_CONNECTION_TIMEOUT_MS)
    try {
        const response = await request(url, controller.signal)
        const latencyMs = Math.round(performance.now() - started)
        return { reachable: true, status: response.status, latencyMs, message: `目标可达（HTTP ${response.status}）` }
    } catch (error) {
        const latencyMs = Math.round(performance.now() - started)
        const isTimeout = error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')
        return { reachable: false, status: null, latencyMs, message: isTimeout ? '连接超时' : '连接失败' }
    } finally {
        clearTimeout(timer)
    }
}
