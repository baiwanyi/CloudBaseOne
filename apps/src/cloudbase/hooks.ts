/**
 * CloudBase 访问 hooks，向业务组件提供 SDK 应用与认证实例。
 * 复用约定：实例由 CloudBaseAppProvider 注入，调用方只依赖本模块。
 * 关键约束：脱离 Provider 使用时立即报错，避免返回空实例造成隐性故障。
 */
import { useContext } from 'react'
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
