/**
 * 日志查询作用域：在公共字段之上承载动作与会话身份。
 * 复用约定：公共字段由 runtime 的 createBaseScope 生成，本模块只追加查询函数专属字段。
 * 关键约束：uid 仅由会话守卫回填，handler 不得自行改写；作用域不承载请求体或密钥。
 */
import { createBaseScope } from 'cloudfunctionone/runtime/middleware'
import type { RequestScopeBase, ScopeSeed } from 'cloudfunctionone/runtime/middleware'
import { metrics } from '../lib/metrics'

export interface SystemScope extends RequestScopeBase {
    readonly startMono: number
    action: string
    uid: string | null
}

export function createSystemScope(seed: ScopeSeed): SystemScope {
    metrics.requestStart()
    return {
        ...createBaseScope(seed),
        startMono: performance.now(),
        action: 'system/router',
        uid: null,
    }
}
