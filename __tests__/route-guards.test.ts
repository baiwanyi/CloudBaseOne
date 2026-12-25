/**
 * 前端路由守卫测试：覆盖本地缓存即时判定、Cookie 会话恢复、并发合并与重定向口径。
 * 复用约定：桩替换 sessionStorage 与 authService.sessionCheck，直接调用 loader 不启动浏览器路由。
 * 关键约束：有本地会话时切换不发探测；缓存缺失时凭 Cookie 恢复且不误判网络异常为未登录。
 */
import { RouterContextProvider, type LoaderFunctionArgs } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getUserInfo, setUserInfo } from '@apps/cloudbase/session'

const { sessionCheckMock, setCsrfTokenMock } = vi.hoisted(() => ({
    sessionCheckMock: vi.fn(),
    setCsrfTokenMock: vi.fn(),
}))

vi.mock('@apps/services', () => ({
    authService: { sessionCheck: sessionCheckMock },
}))

vi.mock('@apps/utils', () => ({
    ROUTES: { LOGIN: '/auth/login' },
    setCsrfToken: setCsrfTokenMock,
    clearCsrfToken: vi.fn(),
}))

/** 有效的服务端会话探测结果 */
const RESTORED_STATE = {
    authenticated: true,
    uid: 'u1',
    csrfToken: 'csrf-1',
    user: { uid: 'u1', nickname: '管理员', permissions: ['content:read'] },
    permissions: ['content:read'],
}

/** 内存会话存储桩 */
function createStorage(): Storage {
    const data = new Map<string, string>()
    return {
        get length(): number {
            return data.size
        },
        clear: (): void => {
            data.clear()
        },
        getItem: (key: string): string | null => data.get(key) ?? null,
        key: (index: number): string | null => Array.from(data.keys())[index] ?? null,
        removeItem: (key: string): void => {
            data.delete(key)
        },
        setItem: (key: string, value: string): void => {
            data.set(key, value)
        },
    }
}

/** 构造 loader 参数 */
function makeArgs(url: string): LoaderFunctionArgs {
    return {
        request: new Request(url),
        url: new URL(url),
        pattern: '/',
        params: {},
        context: new RouterContextProvider(),
    }
}

/** 捕获 loader 抛出的重定向响应 */
async function catchRedirect(run: () => null | Promise<null>): Promise<Response> {
    try {
        await run()
    } catch (error) {
        if (error instanceof Response) return error
        throw error
    }
    throw new Error('预期抛出重定向响应')
}

beforeEach(() => {
    vi.resetModules()
    sessionCheckMock.mockReset()
    setCsrfTokenMock.mockReset()
    vi.stubGlobal('sessionStorage', createStorage())
})

afterEach(() => {
    vi.unstubAllGlobals()
})

describe('前端路由守卫', () => {
    it('本地有会话时同步放行且不发探测', async () => {
        setUserInfo({ uid: 'u1', permissions: ['content:read'] })
        const { authLoader, permissionLoader } = await import('@apps/cloudbase/guards')
        await expect(authLoader(makeArgs('http://localhost/'))).resolves.toBeNull()
        expect(permissionLoader('content:read')(makeArgs('http://localhost/content'))).toBeNull()
        expect(permissionLoader('content:read')(makeArgs('http://localhost/media'))).toBeNull()
        expect(sessionCheckMock).not.toHaveBeenCalled()
    })

    it('权限不足时同步跳 403 且不发探测', async () => {
        setUserInfo({ uid: 'u1', permissions: ['content:read'] })
        const { permissionLoader } = await import('@apps/cloudbase/guards')
        const response = await catchRedirect(() => permissionLoader('logs:read')(makeArgs('http://localhost/logs')))
        expect(response.status).toBe(302)
        expect(response.headers.get('location')).toBe('/403')
        expect(sessionCheckMock).not.toHaveBeenCalled()
    })

    it('本地无会话时凭 Cookie 探测恢复并重建本地缓存', async () => {
        sessionCheckMock.mockResolvedValue(RESTORED_STATE)
        const { authLoader } = await import('@apps/cloudbase/guards')
        await expect(authLoader(makeArgs('http://localhost/'))).resolves.toBeNull()
        expect(sessionCheckMock).toHaveBeenCalledTimes(1)
        expect(setCsrfTokenMock).toHaveBeenCalledWith('csrf-1')
        expect(getUserInfo()?.uid).toBe('u1')
        expect(getUserInfo()?.permissionKeys).toEqual(['content:read'])
    })

    it('父子路由并发恢复共享同一次探测并按新权限放行', async () => {
        sessionCheckMock.mockResolvedValue(RESTORED_STATE)
        const { authLoader, permissionLoader } = await import('@apps/cloudbase/guards')
        const parent = authLoader(makeArgs('http://localhost/content'))
        const child = permissionLoader('content:read')(makeArgs('http://localhost/content'))
        await expect(parent).resolves.toBeNull()
        await expect(child).resolves.toBeNull()
        expect(sessionCheckMock).toHaveBeenCalledTimes(1)
        expect(getUserInfo()?.permissionKeys).toEqual(['content:read'])
    })

    it('探测确认未认证时清理缓存并跳登录页', async () => {
        sessionCheckMock.mockResolvedValue(null)
        const { authLoader } = await import('@apps/cloudbase/guards')
        const response = await catchRedirect(() => authLoader(makeArgs('http://localhost/content')))
        expect(response.status).toBe(302)
        expect(response.headers.get('location')).toBe('/auth/login?redirect_to=%2Fcontent')
        expect(getUserInfo()).toBeNull()
    })

    it('探测遇网络异常时不误判为未登录', async () => {
        sessionCheckMock.mockRejectedValue(new Error('network down'))
        const { authLoader } = await import('@apps/cloudbase/guards')
        await expect(authLoader(makeArgs('http://localhost/content'))).rejects.toThrow('network down')
        expect(getUserInfo()).toBeNull()
    })
})
