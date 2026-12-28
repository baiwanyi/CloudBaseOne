/**
 * 自定义 API 设置契约：声明端点鉴权模式、权限码、限流档位与开放清单元数据。
 * 复用约定：供云函数冷启动期装配守卫链、系统开放清单与测试用例共用同一声明。
 * 关键约束：本包只含类型与常量，禁止引入运行时依赖或密钥；公开端点不得声明权限码，会话端点必须声明权限码。
 */
import type { PermissionCodeValue } from './permission'

/** 端点鉴权模式：public 匿名只读、session 用户会话、app 应用凭证、internal 服务间密钥 */
export type ApiAuthMode = 'public' | 'session' | 'app' | 'internal'

/** 限流档位：与认证前/后守卫链分级对应 */
export type ApiRateKind = 'public' | 'read' | 'write' | 'upload' | 'token' | 'export'

/** 端点所属云函数或业务模块分组 */
export type ApiGroup = 'service' | 'options' | 'content' | 'auth' | 'system' | 'modules'

/** 限流参数：窗口内允许的请求次数 */
export interface ApiRateSetting {
    readonly points: number
    readonly durationSeconds: number
}

/** 自定义 API 端点设置：声明与处理逻辑分离，冷启动期统一组合 */
export interface ApiSetting {
    readonly path: string
    readonly method: 'POST' | 'GET' | 'DELETE'
    readonly group: ApiGroup
    readonly auth: ApiAuthMode
    readonly permission?: PermissionCodeValue
    readonly rateKind: ApiRateKind
    readonly rateLimit?: ApiRateSetting
    readonly isOpen?: boolean
    readonly summary: string
}

/** 统一限流档位：公开与读 60/120 次每分钟，写 120，上传 100，令牌 10，导出 5 */
export const API_RATE_PRESETS: Readonly<Record<ApiRateKind, ApiRateSetting>> = Object.freeze({
    public: { points: 60, durationSeconds: 60 },
    read: { points: 120, durationSeconds: 60 },
    write: { points: 120, durationSeconds: 60 },
    upload: { points: 100, durationSeconds: 60 },
    token: { points: 10, durationSeconds: 60 },
    export: { points: 5, durationSeconds: 60 },
})
