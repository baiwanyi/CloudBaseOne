/**
 * CloudBase 运行时就绪状态契约，供依赖 SDK 的组件查询初始化结果。
 * 复用约定：与 CloudBaseAppProvider 配套，统一通过 useCloudBaseReady 读取。
 * 关键约束：未配置环境时状态为未就绪，请求相关能力不得被调用。
 */
'use client'

import { createContext, useContext } from 'react'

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
