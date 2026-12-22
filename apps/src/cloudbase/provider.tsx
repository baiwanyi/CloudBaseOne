/**
 * CloudBase 全局 Provider，按 cloudsdkone 实例规范初始化并注入 app/auth 门面。
 * 复用约定：实例统一由 CloudBaseApp.getInstance 创建，认证经 AuthService 门面透出，业务 Hooks 只依赖 Context 类型。
 * 关键约束：cloudsdkone 强制内存凭证存储，刷新页面后需重新登录；未配置时仍渲染页面并标记未就绪。
 */
'use client'

import { AuthService, CloudBaseApp } from 'cloudsdkone'
import { useMemo } from 'react'
import { CloudBaseContext } from './context'
import { CloudBaseReadyContext } from './ready'
import type { CloudBaseConfig } from './config'
import type { ReactElement, ReactNode } from 'react'

interface CloudBaseAppProviderProps {
    children: ReactNode
    config: CloudBaseConfig | null
}

export function CloudBaseAppProvider({
    children,
    config,
}: CloudBaseAppProviderProps): ReactElement {
    const value = useMemo(() => {
        if (!config) return null
        const sdkApp = CloudBaseApp.getInstance({
            env: config.env,
            ...(config.accessKey ? { accessKey: config.accessKey } : {}),
            persistence: 'session',
            auth: { detectSessionInUrl: true },
        })
        return { app: sdkApp.raw, auth: new AuthService(sdkApp) }
    }, [config])

    return (
        <CloudBaseContext.Provider value={value}>
            <CloudBaseReadyContext.Provider value={{ ready: value !== null, error: null }}>
                {children}
            </CloudBaseReadyContext.Provider>
        </CloudBaseContext.Provider>
    )
}
