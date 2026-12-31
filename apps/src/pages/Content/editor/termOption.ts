/**
 * 分类/标签选择器的选项契约：触发区与弹层选项网格共用的最小数据结构。
 * 复用约定：TermSelector 及其子组件统一从此文件导入，避免子组件反向依赖主组件模块；
 * value 为表单回写值，label 同时承担展示与搜索匹配。
 * 关键约束：字段只读，调用方不得就地修改选项对象。
 */
export interface TermOption {
    readonly value: string
    readonly label: string
}
