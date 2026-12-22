/**
 * 主题类型契约：定义前端主题的取值集合，供主题相关 API 复用。
 * 复用约定：主题状态与持久化由 next-themes 承担，本模块只保留稳定的类型别名。
 * 关键约束：仅导出类型，不持有任何运行时 Context 或状态。
 */

export type Theme = 'light' | 'dark'
