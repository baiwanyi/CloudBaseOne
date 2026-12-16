/**
 * CloudBase 全局 Provider，按配置初始化 SDK 并注入 app/auth 实例。
 * 复用约定：配置由启动入口读取后传入，未配置时仍渲染页面并标记未就绪。
 * 关键约束：不在 Provider 内重试或伪造环境；认证能力仅在使用实例时校验。
 */
'use client'

import cloudbase from '@cloudbase/js-sdk'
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
        const app = cloudbase.init({
            env: config.env,
            ...(config.accessKey ? { accessKey: config.accessKey } : {}),
            auth: { detectSessionInUrl: true },
        })
        const auth = app.auth({ persistence: 'session' })
        return { app, auth }
    }, [config])

    return (
        <CloudBaseContext.Provider value={value}>
            <CloudBaseReadyContext.Provider value={{ ready: value !== null, error: null }}>
                {children}
            </CloudBaseReadyContext.Provider>
        </CloudBaseContext.Provider>
    )
}
