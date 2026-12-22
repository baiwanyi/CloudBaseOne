/**
 * 统一 API 响应解包：契约与解包实现位于 @cloudbaseone/response，本模块保持 @apps/utils 对外入口稳定。
 * 复用约定：所有请求工具共用本模块，调用方按 ApiBizError.code 做差异化处理。
 * 关键约束：仅接受含 result 键的 V4 成功响应，失败一律抛出带字符串码的业务错误。
 */

export { ApiBizError, unwrapFunctionResponse as unwrapApiResponse } from '@cloudbaseone/response'
