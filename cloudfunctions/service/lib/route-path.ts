/**
 * 入口路径适配：补回被网关剥掉的 /service 前缀，并从事件读取路径。
 * 复用约定：路径规范化委托 @packages/fn，本文件只声明本函数专属的前缀与路由根。
 * 关键约束：只识别 /notify、/file、/public、/admin、/business 与 /internal 路由根。
 */
import { readHttpPath as readPath, withPath } from '@packages/fn'

export const API_PREFIX = '/service'

const ROUTE_ROOTS = ['/notify', '/file', '/public', '/admin', '/business', '/internal'] as const

/** 从事件读取并规范化路径 */
export function readHttpPath(event: unknown): string {
    return readPath(event, API_PREFIX, ROUTE_ROOTS)
}

export { withPath }
