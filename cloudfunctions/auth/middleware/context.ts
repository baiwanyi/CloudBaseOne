/**
 * 认证作用域：在公共请求字段之上承载会话 id、可信 uid 与 Cookie 写回意图。
 * 复用约定：公共字段由 runtime 的 createBaseScope 生成，handler 回填会话态，出口据此输出 Set-Cookie。
 * 关键约束：uid 只由验签/会话解析写入， handler 不得从请求体直接赋值；Cookie 意图仅 set/clear 二选一。
 */
import { createBaseScope, type RequestScopeBase, type ScopeSeed } from 'cloudfunctionone/runtime/middleware'

/** Cookie 写回意图 */
export interface CookieIntent {
    /** 要写入的 Set-Cookie 值；clear 意图时传过期 Cookie */
    readonly value: string
}

/** 认证请求作用域 */
export interface AuthScope extends RequestScopeBase {
    /** 从 Cookie 解析出的会话 id */
    sid: string | null
    /** 经会话解析或验签确认的可信 uid */
    uid: string | null
    /** 会话 Cookie 写回意图（换票/续期/登出） */
    cookie: CookieIntent | null
    /** 刷新令牌 Cookie 写回意图（换票/刷新/登出） */
    refreshCookie: CookieIntent | null
}

/** 构造认证作用域 */
export function createAuthScope(seed: ScopeSeed): AuthScope {
    return {
        ...createBaseScope(seed),
        sid: null,
        uid: null,
        cookie: null,
        refreshCookie: null,
    }
}
