/**
 * CloudBase 运行时上下文定义，承载 SDK 应用与认证实例。
 * 复用约定：Provider 写入上下文，hooks 通过统一类型访问，避免循环依赖。
 * 关键约束：实例类型从 SDK 初始化返回值推导，不手写不稳定的内部接口。
 */
import cloudbase from '@cloudbase/js-sdk'
import { createContext } from 'react'

export type CloudbaseApp = ReturnType<typeof cloudbase.init>
export type CloudbaseAuth = ReturnType<CloudbaseApp['auth']>

export interface CloudBaseContextValue {
    app: CloudbaseApp
    auth: CloudbaseAuth
}

export const CloudBaseContext = createContext<CloudBaseContextValue | null>(null)
