/**
 * CloudBase 运行时上下文定义，承载 SDK 应用与认证实例。
 * 复用约定：Provider 写入上下文，hooks 通过统一类型访问，避免循环依赖。
 * 关键约束：实例类型从 SDK 初始化返回值推导，不手写不稳定的内部接口。
 */
import { createContext } from 'react'
import type { AuthFacade } from './auth-facade'
import type { SdkApp } from 'cloudsdkone'

export type CloudbaseApp = SdkApp
export type CloudbaseAuth = AuthFacade

export interface CloudBaseContextValue {
    app: CloudbaseApp
    auth: CloudbaseAuth
}

export const CloudBaseContext = createContext<CloudBaseContextValue | null>(null)
