/**
 * 入口路径适配：补回被网关剥掉的 /logistics 前缀，并从事件读取路径。
 * 复用约定：路径规范化委托 @packages/fn，本文件只声明本函数专属的前缀与路由根。
 * 关键约束：只识别 /accounts、/deliveries、/print 与 /callback 路由根，避免把任意路径误判为挂载前缀。
 */
import { readHttpPath as readPath, withPath } from '@packages/fn'

export const API_PREFIX = '/logistics'

const ROUTE_ROOTS = ['/accounts', '/deliveries', '/print', '/callback'] as const

/** 从事件读取并规范化路径 */
export function readHttpPath(event: unknown): string {
    return readPath(event, API_PREFIX, ROUTE_ROOTS)
}

export { withPath }
