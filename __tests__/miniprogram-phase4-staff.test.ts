/**
 * A5 店员态登录与权限映射测试：校验 HMAC 短期会话、openid 绑定解析与终端/会话双守卫。
 * 复用约定：内存 RPC 桩与可注入 fetcher 驱动，不连接数据库或微信接口。
 * 关键约束：令牌 12 小时有效且签名恒定时间比较；未绑定/停用店员拒绝，响应不回显 openid 与手机号。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_TENANT_ID, getRolePermissions, PermissionCode } from '@packages/contracts'
import {
    createTerminalOrSessionGuard,
    createTerminalSessionGuard,
    signTerminalSession,
    verifyTerminalSession,
} from '@packages/fn'
import type { AuthFunctionConfig } from '../cloudfunctions/auth/lib/config'
import type { RouteContext } from 'cloudfunctionone/runtime/core'
import { createAuthScope } from '../cloudfunctions/auth/middleware/context'
import { createTerminalLoginRoutes } from '../cloudfunctions/auth/routes/terminal-login'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const NOW = 1_800_000_000_000
const SECRET = 'test-terminal-session-secret'
const LOGIN_FETCHER = async (): Promise<Response> =>
    new Response(JSON.stringify({ openid: 'openid-staff-1' }), { status: 200 })

const CONFIG: AuthFunctionConfig = {
    envId: 'env-test',
    region: null,
    apiKey: 'key-test',
    accessKey: 'key-test',
    wechatMiniAppId: 'wx-app',
    wechatMiniAppSecret: 'wx-secret',
    terminalSessionKey: SECRET,
}

function makeCtx(path: string, body: Record<string, unknown>, authorization = ''): RouteContext<ReturnType<typeof createAuthScope>> {
    const rawBody = JSON.stringify(body)
    const scope = createAuthScope({ requestId: 'req-6', startedAt: NOW })
    scope.tenantId = DEFAULT_TENANT_ID
    return {
        request: {
            event: null,
            requestId: 'req-6',
            startedAt: NOW,
            method: 'POST',
            rawPath: path,
            path,
            headers: authorization ? { 'content-type': 'application/json', authorization } : { 'content-type': 'application/json' },
            query: {},
            rawBody,
            bodyBytes: rawBody.length,
            bodyDigest: '',
            clientIp: '1.2.3.4',
        },
        scope,
        params: {},
    }
}

const STAFF = {
    uid: 'staff-uid-1',
    tenantUserId: 12,
    tenantId: 1,
    userName: '收银员甲',
    roleCode: 'cashier',
    status: 'ACTIVE',
}

describe('A5 店员绑定数据库迁移', () => {
    it('0088 与 0139 逐字一致，表 FORCE RLS 且函数仅授 service_role', () => {
        expect(read('modules/miniprogram/database/schema/0088_terminal_staff.sql')).toBe(
            read('modules/miniprogram/database/migrations/0139_terminal_staff.sql'),
        )
        const sql = read('modules/miniprogram/database/schema/0088_terminal_staff.sql')
        expect(sql).toContain('ALTER TABLE cbos.terminal_staff_openid FORCE ROW LEVEL SECURITY')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.terminal_staff_bind')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.terminal_staff_resolve')
    })
})

describe('终端 HMAC 短期会话', () => {
    it('签发与校验成功，篡改签名或过期令牌被拒绝', () => {
        const issued = signTerminalSession({
            uid: STAFF.uid, tenantId: 1, roleCode: 'cashier',
            permissions: getRolePermissions('cashier'), storeId: null,
        }, SECRET)
        expect(issued.token.startsWith('t1.')).toBe(true)
        const verified = verifyTerminalSession(issued.token, SECRET)
        expect(verified).toMatchObject({ uid: STAFF.uid, tenantId: 1, roleCode: 'cashier' })
        expect(verifyTerminalSession(`${issued.token}x`, SECRET)).toBeNull()
        expect(verifyTerminalSession(issued.token, 'wrong-secret')).toBeNull()

        const expired = signTerminalSession({
            uid: STAFF.uid, tenantId: 1, roleCode: 'cashier',
            permissions: getRolePermissions('cashier'), storeId: null,
        }, SECRET, -1)
        expect(verifyTerminalSession(expired.token, SECRET)).toBeNull()
    })

    it('终端守卫回填身份与权限，权限不足/密钥缺失/无效令牌分别返回 403/503/401', () => {
        const issued = signTerminalSession({
            uid: STAFF.uid, tenantId: 1, roleCode: 'store_manager',
            permissions: getRolePermissions('store_manager'), storeId: null,
        }, SECRET)
        const guard = createTerminalSessionGuard(SECRET, PermissionCode.PRODUCT_UPDATE)
        const scope = createAuthScope({ requestId: 'r', startedAt: NOW })
        const allowed = makeCtx('/terminal/business/print/reprint', {}, `Bearer ${issued.token}`)
        guard(allowed.request, scope)
        expect(scope.uid).toBe(STAFF.uid)
        expect(scope.tenantId).toBe(1)
        expect(scope.authMode).toBe('session')

        const readOnlyToken = signTerminalSession({
            uid: STAFF.uid, tenantId: 1, roleCode: 'cashier',
            permissions: getRolePermissions('cashier'), storeId: null,
        }, SECRET)
        const denied = makeCtx('/terminal/business/print/reprint', {}, `Bearer ${readOnlyToken.token}`)
        expect(() => guard(denied.request, createAuthScope({ requestId: 'r', startedAt: NOW })))
            .toThrow('权限不足，无法执行该操作')

        try {
            createTerminalSessionGuard(null)(allowed.request, scope)
            expect.unreachable()
        } catch (error) {
            expect(error).toMatchObject({ status: 503, code: 'TERMINAL_SESSION_NOT_CONFIGURED' })
        }
        try {
            guard(makeCtx('/x', {}, 'Bearer t1.invalid').request, scope)
            expect.unreachable()
        } catch (error) {
            expect(error).toMatchObject({ status: 401, code: 'AUTH_EXPIRED' })
        }
    })

    it('双守卫按 t1. 前缀区分终端令牌与 CloudBase Auth 令牌', async () => {
        const issued = signTerminalSession({
            uid: STAFF.uid, tenantId: 1, roleCode: 'store_manager',
            permissions: getRolePermissions('store_manager'), storeId: null,
        }, SECRET)
        const sessionGuard = vi.fn(async () => {
            throw new Error('WEB_SESSION')
        })
        const combined = createTerminalOrSessionGuard(SECRET, PermissionCode.NOTIFY_UPDATE, sessionGuard)
        const scope = createAuthScope({ requestId: 'r', startedAt: NOW })
        await combined(makeCtx('/service/business/offline/health', {}, `Bearer ${issued.token}`).request, scope)
        expect(scope.uid).toBe(STAFF.uid)
        expect(sessionGuard).not.toHaveBeenCalled()
        await expect(combined(makeCtx('/x', {}, 'Bearer web-token').request, scope))
            .rejects.toThrow('WEB_SESSION')
    })
})

describe('A5 店员登录与管理绑定端点', () => {
    it('未绑定店员返回 403 STAFF_NOT_BOUND，绑定店员签发不含敏感信息的令牌', async () => {
        const callRpc = vi.fn(async () => null)
        const unbound = createTerminalLoginRoutes({
            config: CONFIG, resolveIdentity: vi.fn(), callRpc, fetcher: LOGIN_FETCHER,
        })
        await expect(unbound[0]?.handler(makeCtx('/auth/public/mini-program/staff-login', {
            wxLoginCode: 'wx-code',
        }))).rejects.toMatchObject({ status: 403, code: 'STAFF_NOT_BOUND' })

        callRpc.mockResolvedValue(STAFF)
        const bound = createTerminalLoginRoutes({
            config: CONFIG, resolveIdentity: vi.fn(), callRpc, fetcher: LOGIN_FETCHER,
        })
        const result = await bound[0]?.handler(makeCtx('/auth/public/mini-program/staff-login', {
            wxLoginCode: 'wx-code',
        }))
        expect(result?.status).toBe(200)
        const payload = result?.payload as { result: { accessToken: string; user: Record<string, unknown> } }
        expect(payload.result.accessToken.startsWith('t1.')).toBe(true)
        expect(JSON.stringify(payload.result)).not.toContain('openid-staff-1')
        expect(callRpc).toHaveBeenCalledWith('terminal_staff_resolve', {
            p_tenant_id: 1, p_openid: 'openid-staff-1',
        })
    })

    it('微信登录码无效时归一为 401 WECHAT_LOGIN_INVALID', async () => {
        const invalidFetcher = async (): Promise<Response> =>
            new Response(JSON.stringify({ errcode: 40029 }), { status: 200 })
        const routes = createTerminalLoginRoutes({
            config: CONFIG,
            resolveIdentity: vi.fn(),
            callRpc: vi.fn(),
            fetcher: invalidFetcher,
        })
        await expect(routes[0]?.handler(makeCtx('/auth/public/mini-program/staff-login', {
            wxLoginCode: 'invalid-code',
        }))).rejects.toMatchObject({ status: 401, code: 'WECHAT_LOGIN_INVALID' })
    })

    it('凭据缺失返回 503，管理绑定端点校验 system:user 权限', async () => {
        const noKey = createTerminalLoginRoutes({
            config: { ...CONFIG, terminalSessionKey: null },
            resolveIdentity: vi.fn(), callRpc: vi.fn(), fetcher: LOGIN_FETCHER,
        })
        await expect(noKey[0]?.handler(makeCtx('/auth/public/mini-program/staff-login', {
            wxLoginCode: 'wx-code',
        }))).rejects.toMatchObject({ status: 503, code: 'TERMINAL_SESSION_NOT_CONFIGURED' })

        const resolveIdentity = vi.fn(async () => ({
            uid: 'admin-uid', tenantId: 1, permissions: [PermissionCode.PRODUCT_READ],
        }))
        const bindRoutes = createTerminalLoginRoutes({
            config: CONFIG, resolveIdentity, callRpc: vi.fn(), fetcher: LOGIN_FETCHER,
        })
        await expect(bindRoutes[1]?.handler(makeCtx(
            '/auth/admin/mini-program/staff-bind', { tenantUserId: 12, openid: 'openid-staff-1' }, 'Bearer web',
        ))).rejects.toMatchObject({ status: 403, code: 'AUTH_FORBIDDEN' })
    })
})
