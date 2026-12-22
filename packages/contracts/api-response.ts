/**
 * API 响应契约：统一到 V4 四字段包络，契约定义源位于 @cloudbaseone/response。
 * 复用约定：前端与云函数一律从本文件按 @packages/contracts 具名导入响应相关类型与错误。
 * 关键约束：本模块只做类型与错误的重导出，不引入任何运行时依赖。
 */

export { ApiBizError } from '@cloudbaseone/response'
export type { FunctionError, FunctionResponse } from '@cloudbaseone/response'
