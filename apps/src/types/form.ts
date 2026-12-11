/**
 * 基础表单数据类型，供通用表单组件与对话框共用。
 * 复用约定：字段命名与后端 DTO 保持一致，不在前端另建别名。
 * 关键约束：敏感字段（手机号、角色）由服务端管理，前端表单不承载。
 */
export interface UserFormData {
    nickname: string
    email: string
}

export interface RoleFormData {
    name: string
    key: string
    desc: string
}

export interface RoleOption {
    id: number
    name: string
    key: string
}
