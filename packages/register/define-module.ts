/**
 * 模块声明构造器：为扩展层模块提供带类型校验的定义入口。
 * 复用约定：模块名、数据库 schema、菜单分组、配置项与文件归属目录在 defineModule/defineGroupModule 中一次声明；
 * schema 名称校验复用 @packages/shared-utils/pg-schema，与 PG_SCHEMA 保持同一格式规则。
 * 关键约束：模块名与文件归属模块键格式唯一且非空，schema 非空时须为 A-Za-z0-9 且最长 8 位，构造阶段即校验。
 */
import { normalizePgSchema } from '@packages/shared-utils/pg-schema'
import type { ModuleDefinition, ModuleGroupDefinition } from './types'

export function defineModule(definition: ModuleDefinition): ModuleDefinition {
    if (!definition.name.trim()) {
        throw new Error('[register] 模块名称不能为空')
    }
    normalizePgSchema(definition.schema, `[register] 模块 ${definition.name} 的 schema`)
    const seen = new Set<string>()
    for (const fileModule of definition.fileModules ?? []) {
        if (!/^[a-z][a-z0-9_]{0,31}$/u.test(fileModule.key)) {
            throw new Error(`[register] 文件归属模块键不合法：${fileModule.key}`)
        }
        if (!fileModule.label.trim() || fileModule.label.length > 64) {
            throw new Error(`[register] 文件归属模块标签不合法：${fileModule.key}`)
        }
        if (seen.has(fileModule.key)) {
            throw new Error(`[register] 文件归属模块重复：${fileModule.key}`)
        }
        seen.add(fileModule.key)
    }
    return definition
}

/**
 * 大模块声明构造器：声明 modules/<group>/module.ts 的大模块名与小模块清单。
 * 复用约定：大模块内小模块在 modules 数组中聚合声明，页面仍由约定式扫描按小模块目录发现。
 * 关键约束：大模块名非空且与目录名一致；小模块名非空且在大模块内唯一，构造阶段即校验。
 */
export function defineGroupModule(definition: ModuleGroupDefinition): ModuleGroupDefinition {
    if (!definition.name.trim()) {
        throw new Error('[register] 大模块名称不能为空')
    }
    normalizePgSchema(definition.schema, `[register] 大模块 ${definition.name} 的 schema`)
    if (definition.modules.length === 0) {
        throw new Error('[register] 大模块至少需要声明一个小模块')
    }
    const seen = new Set<string>()
    for (const module of definition.modules) {
        if (!module.name.trim()) {
            throw new Error('[register] 模块名称不能为空')
        }
        normalizePgSchema(module.schema, `[register] 模块 ${module.name} 的 schema`)
        if (seen.has(module.name)) {
            throw new Error(`[register] 模块名称重复：${module.name}`)
        }
        seen.add(module.name)
    }
    return definition
}
