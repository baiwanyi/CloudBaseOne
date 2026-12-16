/**
 * CloudBase 访问 hooks，向业务组件提供 SDK 应用与认证实例。
 * 复用约定：实例由 CloudBaseAppProvider 注入，调用方只依赖本模块。
 * 关键约束：脱离 Provider 使用时立即报错，避免返回空实例造成隐性故障。
 */
import { useCallback, useContext } from 'react'
import {
    CloudBaseContext,
    type CloudbaseAuth,
    type CloudBaseContextValue,
} from './context'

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
