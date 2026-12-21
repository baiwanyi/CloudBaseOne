/**
 * 入口路径适配：补回被网关剥掉的 /content 前缀，并从事件读取路径。
 * 复用约定：事件形状判定复用 runtime 的 isRecord，与 auth/options 的同构实现一致。
 * 关键约束：只识别本函数固定的 /admin、/public 路由根，避免误判挂载前缀。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'

export const API_PREFIX = '/content'

const ROUTE_ROOTS = ['/admin', '/public'] as const

export function readHttpPath(event: unknown): string {
    if (!isRecord(event)) return '/'
    const path = event['path']
    if (typeof path !== 'string') return '/'
    const normalized = path.split('?')[0] ?? '/'
    if (normalized === API_PREFIX) return `${API_PREFIX}/`
    if (ROUTE_ROOTS.some((root) => normalized === root || normalized.startsWith(`${root}/`))) {
        return `${API_PREFIX}${normalized}`
    }
    return normalized
}

export function withPath(event: unknown, path: string): unknown {
    return isRecord(event) ? { ...event, path } : event
}
