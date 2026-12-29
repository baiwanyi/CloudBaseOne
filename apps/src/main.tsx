/**
 * 应用启动入口：聚合扩展模块注册、构建路由并挂载全局 Provider。
 * 复用约定：内置功能页位于 apps/src/pages 并由路由表静态登记，自定义页面与模块来自 modules 目录并按站点配置启停。
 * 关键约束：CloudBase 能力由就绪状态标识，业务组件需自行判断后再调用；401 恢复只依据 SDK 会话与 /auth/currentUser 结果。
 */
'use client'

import { QueryClientProvider } from '@tanstack/react-query'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { CloudBaseAppProvider, readCloudBaseConfig } from '@apps/cloudbase'
import { OAuthSessionBridge } from '@apps/cloudbase/OAuthSessionBridge'
import { clearAuth, setUserInfo } from '@apps/cloudbase/session'
import { getAccessToken } from '@apps/cloudbase/token-reader'
import { AppToaster } from '@apps/layouts/AppToaster'
import { LanguageProvider } from '@apps/layouts/LanguageProvider'
import { ThemeProvider } from '@apps/layouts/ThemeProvider'
import { builtinWidgets } from '@apps/pages/Dashboard/widgets'
import { BuildAppRegister } from '@apps/register/provider'
import { buildAppRouter } from '@apps/register/router'
import { authService } from '@apps/services'
import { queryClient, registerUnauthorizedRecovery, ROUTES } from '@apps/utils'
import { buildAggregatedRegister } from '@packages/register'
import { cloudbaseOneConfig } from '@project-config'
import '@apps/globals.css'

const root = document.getElementById('root')
if (!root) throw new Error('[cloudbaseone] 未找到 #root 挂载点')

/** 401 恢复：用 SDK 当前令牌复核 /auth/currentUser，成功后重建缓存并幂等重试原请求；仅在令牌有效却被拒绝时清理会话并跳登录 */
registerUnauthorizedRecovery(async (): Promise<boolean> => {
    try {
        const token = await getAccessToken()
        if (token === null) return false
        const state = await authService.sessionCheck()
        if (state === null) {
            clearAuth()
            if (window.location.pathname !== ROUTES.LOGIN) {
                const target = encodeURIComponent(`${window.location.pathname}${window.location.search}`)
                window.location.assign(`${ROUTES.LOGIN}?redirect_to=${target}`)
            }
            return false
        }
        setUserInfo({ ...state.user, permissions: state.permissions })
        return true
    } catch {
        return false
    }
})

const config = readCloudBaseConfig()
const aggregated = buildAggregatedRegister(cloudbaseOneConfig.enabledModules, cloudbaseOneConfig.groups)
const builtinWidgetIds = new Set(builtinWidgets.map((widget) => widget.id))
for (const widget of aggregated.widgets) {
    if (builtinWidgetIds.has(widget.id)) {
        throw new Error(`[register] 仪表盘小部件 id 与内置冲突：${widget.id}`)
    }
}
const appRegister = {
    frontend: {
        routes: aggregated.routes,
        anonymousRoutes: aggregated.anonymousRoutes,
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
                        <BuildAppRegister
                            register={appRegister}
                            moduleOptions={aggregated.moduleOptions}
                            fileModules={aggregated.fileModules}>
                            <RouterProvider router={buildAppRouter(appRegister)} />
                        </BuildAppRegister>
                    </LanguageProvider>
                </QueryClientProvider>
            </ThemeProvider>
        </CloudBaseAppProvider>
    </StrictMode>,
)
