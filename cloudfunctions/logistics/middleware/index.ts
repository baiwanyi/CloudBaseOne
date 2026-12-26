/**
 * 中间件汇总出口：作用域工厂与守卫统一从这里取用。
 * 复用约定：业务路由只依赖本出口，不直连叶子文件。
 * 关键约束：本模块不读取环境变量，配置由各守卫经 lib/config 获取。
 */
export { createLogisticsScope, requireTenant, type LogisticsAuthMode, type LogisticsScope } from './context'
export {
    computeCallbackSignature,
    createCallbackSignatureGuard,
    createCidrGuard,
    createJsonGuard,
    createRateGuard,
    createSessionGuard,
    createTenantGuard,
} from './guards'
