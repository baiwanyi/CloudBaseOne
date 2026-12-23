/**
 * 认证 Hook 统一出口：集中导出登录、改密与空闲会话超时编排，供页面与全局布局按需引用。
 * 复用约定：仅做 re-export，不包含业务逻辑；与通用 hooks 目录分离，避免认证逻辑混入公共入口。
 * 关键约束：本目录 Hook 依赖 @apps/hooks 的通用工具，禁止反向导入本入口形成循环依赖。
 */
export * from './useChangePassword'
export * from './useIdleTimeout'
export * from './useLogin'
export * from './useRegister'
