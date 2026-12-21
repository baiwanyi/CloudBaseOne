/**
 * 云函数 HTTP 入口转发层：为 cloudbaseone 构建器生成的 Web 函数 server.ts 提供本地相对路径解析。
 * 复用约定：直接转出框架 middleware/http/server 的 startHttpServer 实现，不在本仓重复逻辑。
 * 关键约束：路径必须与构建器生成代码的 `../../packages/runtime/src/middleware/http/server` 保持一致。
 */
export { startHttpServer } from '../../../../../node_modules/cloudfunctionone/packages/runtime/src/middleware/http/server'
