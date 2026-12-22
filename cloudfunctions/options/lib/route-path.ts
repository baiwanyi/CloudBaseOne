/**
 * 入口路径适配：补回被网关剥掉的 /options 前缀，并从事件读取路径。
 * 复用约定：路径规范化委托 @cloudbaseone/fn-common，本文件只声明本函数专属的前缀与路由根。
 * 关键约束：只识别 /admin、/public、/internal 路由根，避免把任意路径误判为挂载前缀。
 */
import { readHttpPath as readPath, withPath } from '@cloudbaseone/fn-common'

export const API_PREFIX = '/options'

const ROUTE_ROOTS = ['/admin', '/public', '/internal'] as const

/** 从事件读取并规范化路径 */
export function readHttpPath(event: unknown): string {
    return readPath(event, API_PREFIX, ROUTE_ROOTS)
}

export { withPath }
