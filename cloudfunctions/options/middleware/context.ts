/**
 * 系统配置作用域：在公共字段之上承载租户、鉴权方式、动作与密钥摘要。
 * 复用约定：公共字段由 runtime 的 createBaseScope 生成，本模块只追加配置函数专属字段。
 * 关键约束：租户与 action 由守卫回填，handler 不得自行改写绕过鉴权；作用域不承载请求体或密钥。
 */
import { createBaseScope } from 'cloudfunctionone/runtime/middleware'
import type { RequestScopeBase, ScopeSeed } from 'cloudfunctionone/runtime/middleware'

export type OptionAuthMode = 'admin' | 'session' | 'public' | 'internal'

export interface OptionsScope extends RequestScopeBase {
    readonly startMono: number
    action: string
    tenantId: string | null
    authMode: OptionAuthMode
    keyId: string | null
    /** 会话鉴权模式下的用户标识，管理密钥模式为 null */
    sessionUid: string | null
    /** 写操作解析出的配置键名，供完成钩子审计落库；非写操作为 null */
    auditKey: string | null
    /** 可重试失败的重试秒数，供入口输出 Retry-After；无重试要求时为 null */
    retryAfterSeconds: number | null
}

export function createOptionsScope(seed: ScopeSeed): OptionsScope {
    return {
        ...createBaseScope(seed),
        startMono: performance.now(),
        action: 'options/router',
        tenantId: null,
        authMode: 'public',
        keyId: null,
        sessionUid: null,
        auditKey: null,
        retryAfterSeconds: null,
    }
}

/** 取已解析租户：未设置时抛错，由入口归一 */
export function requireTenant(scope: OptionsScope): string {
    if (scope.tenantId === null || scope.tenantId.length === 0) throw new Error('TENANT_MISSING')
    return scope.tenantId
}
