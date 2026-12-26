/**
 * CloudBase 全局 Provider，按 cloudsdkone 实例规范初始化并注入 app/auth 门面。
 * 复用约定：实例统一由 CloudBaseApp.getInstance 创建，认证经 CloudbaseAuthService 门面透出，业务 Hooks 只依赖 Context 类型。
 * 关键约束：authMode 固定 cloudbase 并显式设置 region 为 ap-shanghai（短信验证码仅支持上海地域）；
 * 会话持久化交给 CloudBase Auth SDK（local），页面刷新后凭 SDK 会话恢复并注入 Bearer 令牌；未配置时仍渲染页面并标记未就绪。
 */
'use client'

import { CloudbaseAuthService, CloudBaseApp } from 'cloudsdkone'
import { useMemo } from 'react'
import { AuthFacade, readAccessToken } from './auth'
import { CloudBaseContext, CloudBaseReadyContext } from './context'
import { registerAccessTokenReader } from './token-reader'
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
            region: config.region,
            ...(config.accessKey ? { accessKey: config.accessKey } : {}),
            authMode: 'cloudbase',
            endPointMode: 'GATEWAY',
            persistence: 'local',
            auth: { detectSessionInUrl: true },
        })
        const auth = new AuthFacade(new CloudbaseAuthService(sdkApp))
        registerAccessTokenReader(async (): Promise<string | null> => {
            try {
                return (await readAccessToken(auth)).accessToken
            } catch {
                return null
            }
        })
        return { app: sdkApp.raw, auth }
    }, [config])

    return (
        <CloudBaseContext.Provider value={value}>
            <CloudBaseReadyContext.Provider value={{ ready: value !== null, error: null }}>
                {children}
            </CloudBaseReadyContext.Provider>
        </CloudBaseContext.Provider>
    )
}
