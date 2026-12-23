/**
 * CloudBase 适配层公共出口，集中暴露 Provider、hooks 与配置解析。
 * 复用约定：业务模块只依赖本出口，不直接引用 SDK 内部路径。
 * 关键约束：配置解析与网关地址均在模块加载期按环境变量生成。
 */
export { API_BASE_URL, isRefreshEnabled, readCloudBaseConfig, resolveCloudBaseConfig } from './config'
export { confirmPasswordChange, readAccessToken, requestEmailCode, requestPasswordNonce, sendPhoneCode, signInWithPassword, signUpWithPassword, startOAuth, verifyEmailCode, verifySmsCode } from './auth-adapter'
export type { AccessTokenResult } from './auth-adapter'
export { useAuth, useCloudBase, useSafeSignOut } from './hooks'
export type { SafeSignOut } from './hooks'
export { CloudBaseAppProvider } from './provider'
export { useCloudBaseReady } from './ready'
export type { CloudBaseConfig } from './config'
