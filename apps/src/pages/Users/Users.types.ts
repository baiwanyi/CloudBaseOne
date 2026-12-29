/**
 * 用户管理页面共享类型与工具：集中编辑表单结构、昵称长度上限与创建时间格式化。
 * 复用约定：由 hooks 与 layout/ 子组件共同导入，避免重复声明页面级业务类型与展示工具。
 * 关键约束：仅声明页面级类型与展示工具，组件 Props 留在各自组件文件内；不引入请求逻辑。
 */
'use client'

/** 用户昵称最大长度 */
export const USER_NICKNAME_MAX_LENGTH = 64

/** 用户编辑表单数据 */
export interface UserFormData {
    nickname: string
    role: string
}

/** 格式化创建时间，非正数时间戳显示占位符 */
export function formatUserTime(value: number): string {
    return value > 0 ? new Date(value).toLocaleString('zh-CN') : '-'
}
