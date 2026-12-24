/**
 * 系统配置管理页类型：集中页面内部共享的编辑态结构。
 * 复用约定：由页面主组件与 layout 子组件共同导入，避免子组件反向依赖页面入口。
 * 关键约束：编辑态仅保存键、版本与是否加密，不缓存 secret 明文。
 */

export interface EditorState {
    readonly key: string
    readonly version: number
    readonly isSecret: boolean
}
