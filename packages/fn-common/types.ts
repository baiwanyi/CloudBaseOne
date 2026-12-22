/**
 * 云函数通用基础设施的配置类型：描述 SDK 实例创建所需的最小配置契约。
 * 复用约定：各云函数的 config 模块只需满足本契约即可复用 createLazyApp。
 * 关键约束：本文件只含类型定义，不引入任何运行时依赖。
 */

/** SDK 实例创建所需配置 */
export interface CloudBaseAppConfig {
    readonly envId: string
    readonly region: string | null
    readonly accessKey: string | null
}
