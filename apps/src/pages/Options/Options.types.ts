/**
 * 系统配置管理页类型：集中页面内部共享的编辑态与表单数据结构。
 * 复用约定：由写操作 Hook 与 layout 子组件共同导入，避免子组件反向依赖页面入口。
 * 关键约束：编辑态仅保存键、版本、值类型与候选值，不缓存 secret 明文。
 */
import type { OptionValueTypeName } from '@packages/contracts'

export interface EditorState {
    readonly key: string
    readonly version: number
    readonly isSecret: boolean
    readonly valueType: OptionValueTypeName
    readonly group: string
    readonly desc: string | null
    readonly defaultValue?: string
    readonly candidates?: readonly string[]
}

export interface OptionFormData {
    key: string
    value: string
    group: string
    valueType: OptionValueTypeName
    desc: string
    defaultValue: string
    candidates: readonly string[]
    isPublic: boolean
}
