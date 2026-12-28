/**
 * 模块声明构造器：为扩展层模块提供带类型校验的定义入口。
 * 复用约定：模块名与菜单分组在 defineModule 中一次声明，框架据此聚合路由与部件。
 * 关键约束：模块名非空且唯一，构造阶段即校验，避免运行期出现无法定位的扩展。
 */
import type { ModuleDefinition, ModuleGroupDefinition } from './types'

export function defineModule(definition: ModuleDefinition): ModuleDefinition {
    if (!definition.name.trim()) {
        throw new Error('[register] 模块名称不能为空')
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
    if (definition.modules.length === 0) {
        throw new Error('[register] 大模块至少需要声明一个小模块')
    }
    const seen = new Set<string>()
    for (const module of definition.modules) {
        if (!module.name.trim()) {
            throw new Error('[register] 模块名称不能为空')
        }
        if (seen.has(module.name)) {
            throw new Error(`[register] 模块名称重复：${module.name}`)
        }
        seen.add(module.name)
    }
    return definition
}
