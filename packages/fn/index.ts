/**
 * 云函数侧公共能力统一出口：配置/路径/来源校验与会话鉴权。
 * 复用约定：各云函数统一按 @packages/fn 导入，不再依赖已归并的独立微包。
 * 关键约束：本 barrel 仅聚合导出，不触发 SDK 初始化；CloudBaseAppConfig 由 config 单一定义。
 */
export {
    createCreditClient,
    CreditInsufficientError,
    CreditUnavailableError,
    type CreditClient,
    type CreditClientOptions,
    type CreditReserveRequest,
    type CreditReserveResponse,
    type CreditReserveStatus,
} from './credit-client'
export { buildExportIdempotencyKey, runWithExportCredit, type ExportCreditOptions } from './export-credit'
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
export {
    createTerminalOrSessionGuard,
    createTerminalSessionGuard,
    signTerminalSession,
    TerminalSessionError,
    verifyTerminalSession,
    type TerminalSessionPayload,
    type TerminalSessionScope,
} from './terminal-session'
export { createWechatOpenApiClient, WechatOpenApiError, type WechatOpenApiClient } from './wechat-openapi'
export { createLogSink } from './logging-store'
export { LOG_COLLECTIONS, LOG_LIMITS } from './logging.constants'
export {
    createLazySceneCustomerVerifier,
    exchangeWxLoginCode,
    SceneCustomerError,
    verifySceneCustomer,
    type SceneCustomerContext,
    type SceneCustomerInput,
    type SceneCustomerRpcCaller,
    type SceneCustomerVerifier,
    type WechatMiniCredentials,
} from './scene-customer'
export type {
    CompletionLogContext,
    FailedLogEntry,
    LogRecord,
    LogSink,
    SystemLogType,
} from './logging.types'
export { API_SECURITY_HEADERS, withRequestIdHeader } from './security-headers'
export {
    extractBearerToken,
    resolveTenantIdentity,
    type TenantIdentity,
    type TenantIdentityInput,
    type TenantResolveRpc,
    type TokenUidVerifier,
} from './tenant-auth'
export {
    createGatewayUidVerifier,
    createTenantIdentityResolver,
    createTenantRpcCaller,
    type RpcCaller,
    type TenantRpcConfig,
} from './tenant-session'
