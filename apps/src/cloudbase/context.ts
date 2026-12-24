/**
 * CloudBase 运行时上下文与访问 Hooks：提供 SDK 实例、就绪状态及安全登出能力。
 * 复用约定：Provider 写入上下文，业务组件统一通过本模块 Hooks 读取，避免循环依赖。
 * 关键约束：实例类型从 SDK 初始化返回值推导；脱离 Provider 使用 useCloudBase 时立即报错，useSafeSignOut 在预览阶段返回 no-op。
 */
'use client'

import { createContext, useCallback, useContext } from 'react'
import type { AuthFacade } from './auth'
import type { SdkApp } from 'cloudsdkone'

export type CloudbaseApp = SdkApp
export type CloudbaseAuth = AuthFacade

export interface CloudBaseContextValue {
    app: CloudbaseApp
    auth: CloudbaseAuth
}

export const CloudBaseContext = createContext<CloudBaseContextValue | null>(null)

export interface CloudBaseReadyState {
    ready: boolean
    error: string | null
}

export const CloudBaseReadyContext = createContext<CloudBaseReadyState>({
    ready: false,
    error: null,
})

/** 读取 CloudBase 就绪状态 */
export function useCloudBaseReady(): CloudBaseReadyState {
    return useContext(CloudBaseReadyContext)
}

/** 获取 CloudBase 应用与认证实例 */
export function useCloudBase(): CloudBaseContextValue {
    const context = useContext(CloudBaseContext)
    if (!context) throw new Error('useCloudBase 必须在 CloudBaseAppProvider 内部使用')
    return context
}

/** 获取 CloudBase 认证实例 */
export function useAuth(): CloudbaseAuth {
    return useCloudBase().auth
}

/** 安全登出函数签名；未配置环境时为 no-op，避免布局层在预览阶段抛错 */
export type SafeSignOut = () => Promise<void>

/**
 * 读取安全的登出函数。
 *
 * 与 useAuth 不同，本 Hook 直接读取可空 Context：环境未配置时返回 no-op，
 * 供 AppLayout 的空闲超时与顶栏退出这类“始终挂载”的组件使用。
 */
export function useSafeSignOut(): SafeSignOut {
    const context = useContext(CloudBaseContext)
    return useCallback(async (): Promise<void> => {
        if (!context) return
        await context.auth.signOut()
    }, [context])
}
