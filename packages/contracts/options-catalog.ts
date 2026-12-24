/**
 * 系统配置可添加项目录契约：前后端共享的值类型、配置定义与系统预设元数据。
 * 复用约定：云函数播种与前端管理页下拉均从本契约读取，避免两处维护默认值与候选值。
 * 关键约束：值类型固定为六种展示格式，密钥类配置不在前端目录声明候选值或默认值。
 */
export type OptionValueTypeName = 'string' | 'number' | 'select' | 'multi_select' | 'text' | 'secret'

/** 可添加配置项定义：不含加密实现细节，供目录展示与创建表单使用 */
export interface OptionDefinition {
    key: string
    group: string
    desc: string
    valueType: OptionValueTypeName
    defaultValue?: string
    candidates?: readonly string[]
}

/** 基本信息分类下的 5 项系统预设定义 */
export const SYSTEM_OPTION_DEFINITIONS: readonly OptionDefinition[] = Object.freeze([
    {
        key: 'site_appname',
        group: 'general',
        desc: '站点应用名称（公开元信息）',
        valueType: 'string',
        defaultValue: 'CloudBase One',
    },
    {
        key: 'site_author',
        group: 'general',
        desc: '站点作者（公开元信息）',
        valueType: 'string',
        defaultValue: 'Baiwanyi',
    },
    {
        key: 'site_description',
        group: 'general',
        desc: '站点描述（公开元信息）',
        valueType: 'string',
        defaultValue: '基于 CloudBase 的应用底座',
    },
    {
        key: 'site_keywords',
        group: 'general',
        desc: '站点关键词（公开元信息）',
        valueType: 'string',
        defaultValue: 'CloudBase,应用底座',
    },
    {
        key: 'default_lang',
        group: 'general',
        desc: '默认语言',
        valueType: 'select',
        defaultValue: 'zh-CN',
        candidates: ['zh-CN', 'en'],
    },
])
