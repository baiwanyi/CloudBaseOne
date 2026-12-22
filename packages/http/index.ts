/**
 * HTTP 公共能力统一出口：请求内核与 V4 响应解包。
 * 复用约定：各应用统一按 @cloudbaseone/http 导入，不再依赖已归并的独立微包。
 * 关键约束：本 barrel 仅聚合导出，不绑定任何应用环境常量。
 */
export {
    RequestStatusError,
    createHttpClient,
    type ApiClient,
    type HttpClient,
    type HttpClientConfig,
    type RequestOptions,
    type UnauthorizedRecovery,
} from './http-client'
export { ApiBizError, unwrapFunctionResponse } from './api-response'
