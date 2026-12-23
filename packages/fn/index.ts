/**
 * 云函数侧公共能力统一出口：配置/路径/来源校验与会话鉴权。
 * 复用约定：各云函数统一按 @cloudbaseone/fn 导入，不再依赖已归并的独立微包。
 * 关键约束：本 barrel 仅聚合导出，不触发 SDK 初始化；CloudBaseAppConfig 由 config 单一定义。
 */
export {
    createLazyApp,
    isCidrAllowed,
    isSecretValid,
    isValidCidr,
    readCidrs,
    readEnvInt,
    readEnvString,
    readHttpPath,
    withPath,
    type CloudBaseAppConfig,
    type LazyApp,
} from './config'
export { normalizeScopeKey, parseRoutePath, redactErrorText, redactSensitive, resolveLogTypes, runCompletionLog } from './logging'
export { createLogSink } from './logging-store'
export { LOG_COLLECTIONS, LOG_LIMITS } from './logging.constants'
export type {
    CompletionLogContext,
    FailedLogEntry,
    LogRecord,
    LogSink,
    LoginAlertRecord,
    LoginLogRecord,
    LoginStatus,
    SystemLogType,
} from './logging.types'
export {
    CSRF_HEADER_NAME,
    SESSION_COOKIE_NAME,
    createSessionAuthStore,
    readSessionCookie,
    resolveSessionIdentity,
    verifyCsrfToken,
    type SessionAuthStore,
    type SessionIdentity,
    type SessionView,
} from './session-auth'
