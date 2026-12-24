/**
 * 应用启动入口：聚合扩展模块注册、构建路由并挂载全局 Provider。
 * 复用约定：内置功能页位于 apps/src/pages 并由路由表静态登记，自定义页面与模块来自 modules 目录并按站点配置启停。
 * 关键约束：CloudBase 能力由就绪状态标识，业务组件需自行判断后再调用。
 */
'use client'

import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { CloudBaseAppProvider, isRefreshEnabled, readCloudBaseConfig } from '@apps/cloudbase'
import { OAuthSessionBridge } from '@apps/cloudbase/OAuthSessionBridge'
import { clearAuth, setUserInfo } from '@apps/cloudbase/session'
import { AppToaster } from '@apps/layouts/AppToaster'
import { LanguageProvider } from '@apps/layouts/LanguageProvider'
import { ThemeProvider } from '@apps/layouts/ThemeProvider'
import { BuildAppRegister } from '@apps/register/provider'
import { buildAppRouter } from '@apps/register/router'
import { authService } from '@apps/services'
import { queryClient, registerUnauthorizedRecovery, setCsrfToken } from '@apps/utils'
import { buildAggregatedRegister } from '@packages/register'
import { cloudbaseOneConfig } from '../../cloudbaseone.config'
import '@apps/globals.css'

const root = document.getElementById('root')
if (!root) throw new Error('[cloudbaseone] 未找到 #root 挂载点')

/** 恢复失败时同步撤销服务端会话与刷新令牌，再清理本地缓存 */
const clearExpiredSession = async (): Promise<void> => {
    try {
        await authService.logoutSilently()
    } catch {
        // 服务端撤销失败不阻断本地清理
    }
    clearAuth()
}

/** 401 恢复：开启刷新时优先用 HttpOnly 刷新 Cookie 轮换，否则直接探测会话 Cookie，重建缓存以幂等重试原请求；
 *  刷新或探测遇网络/5xx 异常时保留本地会话不清理，仅在明确未认证（result=null）时清理 */
registerUnauthorizedRecovery(async (): Promise<boolean> => {
    if (isRefreshEnabled) {
        try {
            const refreshed = await authService.refresh()
            if (refreshed !== null) {
                setCsrfToken(refreshed.csrfToken)
                setUserInfo({ ...refreshed.user })
                return true
            }
        } catch {
            return false
        }
    }
    try {
        const state = await authService.sessionCheck()
        if (state === null) {
            await clearExpiredSession()
            return false
        }
        if (state.csrfToken.length > 0) setCsrfToken(state.csrfToken)
        setUserInfo({ ...state.user, permissions: state.permissions })
        return true
    } catch {
        return false
    }
})

const config = readCloudBaseConfig()
const aggregated = buildAggregatedRegister(cloudbaseOneConfig.enabledModules)
const appRegister = {
    frontend: {
        routes: aggregated.routes,
        menuGroups: aggregated.menuGroups,
        dashboard: { widgets: aggregated.widgets },
    },
}

createRoot(root).render(
    <StrictMode>
        <CloudBaseAppProvider config={config}>
            <OAuthSessionBridge />
            <ThemeProvider>
                <AppToaster />
                <QueryClientProvider client={queryClient}>
                    <LanguageProvider>
                        <BuildAppRegister register={appRegister} moduleOptions={aggregated.moduleOptions}>
                            <RouterProvider router={buildAppRouter(appRegister)} />
                        </BuildAppRegister>
                    </LanguageProvider>
                </QueryClientProvider>
            </ThemeProvider>
        </CloudBaseAppProvider>
    </StrictMode>,
)
