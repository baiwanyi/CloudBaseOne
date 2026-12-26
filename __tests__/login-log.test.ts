/**
 * 登录日志链路测试：验证前端服务改走 /auth/admin/loginLogs，且 system 函数不再暴露旧登录日志端点。
 * 复用约定：mock @apps/utils 的 request 断言路径/方法/请求体；路由表直接导入静态声明检查。
 * 关键约束：旧 /system/login-logs 与 /system/login-logs/alerts 不得再注册。
 */
import { describe, expect, it, vi } from 'vitest'
import { AdminEndpoint } from '@packages/contracts'

describe('登录日志前端服务', () => {
    it('经 /auth/admin/loginLogs 发送 POST 查询参数', async () => {
        vi.resetModules()
        const request = vi.fn().mockResolvedValue({ list: [], total: 0, page: 2, pageSize: 20 })
        vi.doMock('@apps/utils', () => ({ request }))
        const { loginLogService } = await import('../apps/src/services/login-log.service')
        const input = { keyword: '张', status: 'FAILED' as const, loginType: 'PASSWORD' as const, page: 2, pageSize: 20 }
        await loginLogService.list(input)
        expect(AdminEndpoint.LOGIN_LOGS).toBe('/auth/admin/loginLogs')
        expect(request).toHaveBeenCalledWith('/auth/admin/loginLogs', {
            method: 'POST',
            body: JSON.stringify(input),
        })
        vi.doUnmock('@apps/utils')
    })
})

describe('system 路由收敛', () => {
    it('不再注册旧 /login-logs 端点', async () => {
        const { routes } = await import('../cloudfunctions/system/routes')
        const paths = routes.map((route) => route.path)
        expect(paths).not.toContain('/login-logs')
        expect(paths).not.toContain('/login-logs/alerts')
        expect(paths).toContain('/logs')
        expect(paths).toContain('/logs/export')
    })
})
