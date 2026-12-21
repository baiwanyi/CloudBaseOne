/**
 * 入口路径适配：补回被网关剥掉的 /auth 前缀，并从事件读取路径。
 * 复用约定：与 options 的同构实现保持一致，事件形状判定用 runtime 的 isRecord。
 * 关键约束：只识别本函数固定的路由根，避免把任意路径误判为挂载前缀。
 */
import { isRecord } from 'cloudfunctionone/runtime/middleware'

export const API_PREFIX = '/auth'

const ROUTE_ROOTS = ['/cloudbase', '/session', '/logout', '/login', '/password'] as const

/** 从事件读取并规范化路径：剥查询串、补回被网关剥掉的前缀 */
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

/** 用规范化路径替换事件中的 path */
export function withPath(event: unknown, path: string): unknown {
    return isRecord(event) ? { ...event, path } : event
}
