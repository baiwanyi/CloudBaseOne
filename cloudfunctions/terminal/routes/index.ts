/**
 * 路由汇总：把终端打印内部端点与管理端点组装为一张路由表。
 * 复用约定：各组路由通过工厂注入 RPC 端口，本文件只做拼接。
 * 关键约束：内部端点统一内部密钥守卫，管理端点统一 product:update 守卫。
 */
import { createBusinessRoutes } from './business'
import { createPrintRoutes } from './print'
import type { TerminalRpc } from '../lib/rpc'
import type { TerminalRoute } from './shared'

export function buildRoutes(rpc: TerminalRpc): readonly TerminalRoute[] {
    return [...createPrintRoutes(rpc), ...createBusinessRoutes(rpc)]
}
