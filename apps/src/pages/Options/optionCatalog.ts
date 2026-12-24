/**
 * 系统配置可添加项目录：按分类汇总系统预设与自定义模块配置，过滤已存在配置项。
 * 复用约定：分类标题取 menuGroups，系统预设与模块定义共享 @packages/contracts 的 OptionDefinition。
 * 关键约束：已创建的键从下拉移除；分类下无可添加项时不返回该分类，避免展示空下拉。
 */
import { IMAGE_GROUP_KEY, IMAGE_GROUP_TITLE, SYSTEM_OPTION_DEFINITIONS, type OptionDefinition, type OptionValueTypeName } from '@packages/contracts'

export interface OptionCatalogGroup {
    key: string
    title: string
    items: readonly OptionDefinition[]
}

export const GENERAL_GROUP_KEY = 'general'
export const GENERAL_GROUP_TITLE = '基本信息'

/** 构建未创建的可添加配置项目录；无可添加项的分类不返回 */
export function buildOptionCatalog(
    menuGroups: readonly { key: string; title: string }[],
    moduleOptions: readonly OptionDefinition[],
    existingKeys: readonly string[],
): OptionCatalogGroup[] {
    const existing = new Set(existingKeys)
    const titles = new Map<string, string>([
        [GENERAL_GROUP_KEY, GENERAL_GROUP_TITLE],
        [IMAGE_GROUP_KEY, IMAGE_GROUP_TITLE],
    ])
    for (const group of menuGroups) {
        titles.set(group.key, group.title)
    }
    const definitions: readonly OptionDefinition[] = [...SYSTEM_OPTION_DEFINITIONS, ...moduleOptions]
    const byGroup = new Map<string, OptionDefinition[]>()
    for (const definition of definitions) {
        if (existing.has(definition.key)) continue
        const list = byGroup.get(definition.group) ?? []
        list.push(definition)
        byGroup.set(definition.group, list)
    }
    return [...byGroup.entries()]
        .filter(([, items]) => items.length > 0)
        .map(([key, items]) => ({ key, title: titles.get(key) ?? key, items }))
}

/** 按值类型校验表单填写值，返回中文错误文案；合法返回 null */
export function validateFormValue(
    value: string,
    valueType: OptionValueTypeName,
    candidates: readonly string[],
): string | null {
    const trimmed = value.trim()
    if (trimmed.length === 0) return '配置值不能为空'
    if (valueType === 'number' && !Number.isFinite(Number(trimmed))) return '配置值须为有效数字'
    if (valueType === 'select' && candidates.length > 0 && !candidates.includes(trimmed)) {
        return '配置值不在可选参数中'
    }
    if (valueType === 'multi_select') {
        const items = trimmed.split(',').map((item) => item.trim())
        if (items.some((item) => item.length === 0)) return '多选项不能包含空值'
        if (candidates.length > 0 && items.some((item) => !candidates.includes(item))) {
            return '配置值不在可选参数中'
        }
    }
    return null
}
