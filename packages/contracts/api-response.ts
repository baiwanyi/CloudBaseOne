/**
 * API 响应契约：V4 四字段包络类型由 cloudfunctionone 框架单一定义，业务错误由本仓响应包提供。
 * 复用约定：前端与云函数从本文件按 @packages/contracts 具名导入响应相关类型与错误，不直接依赖框架路径。
 * 关键约束：本模块只做类型与错误的重导出，不引入任何运行时依赖。
 */

export { ApiBizError } from '@cloudbaseone/response'
export type { FunctionError, FunctionResponse } from 'cloudfunctionone/runtime/shared/envelope'
