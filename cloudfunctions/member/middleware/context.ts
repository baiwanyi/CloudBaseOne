/**
 * 会员作用域：在公共字段之上承载租户、鉴权方式、动作与会话身份。
 * 复用约定：公共字段由 runtime 的 createBaseScope 生成，本模块只追加会员函数专属字段。
 * 关键约束：租户与 action 由守卫/路由回填，handler 不得绕过鉴权自行改写；作用域不承载请求体或密钥。
 */
import { createBaseScope } from 'cloudfunctionone/runtime/middleware'
import type { RequestScopeBase, ScopeSeed } from 'cloudfunctionone/runtime/middleware'

export type MemberAuthMode = 'public' | 'session' | 'internal'

export interface MemberScope extends RequestScopeBase {
    readonly startMono: number
    action: string
    tenantId: number | null
    authMode: MemberAuthMode
    uid: string | null
    permissions: readonly string[]
    /** 操作人标识：会话为 uid，内部密钥为 internal:<keyId> */
    operator: string | null
}

export function createMemberScope(seed: ScopeSeed): MemberScope {
    return {
        ...createBaseScope(seed),
        startMono: performance.now(),
        action: 'member/router',
        tenantId: null,
        authMode: 'public',
        uid: null,
        permissions: [],
        operator: null,
    }
}

export function requireTenant(scope: MemberScope): number {
    if (scope.tenantId === null) throw new Error('TENANT_MISSING')
    return scope.tenantId
}
