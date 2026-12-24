/**
 * 模块配置项收集：从已启用的模块声明中汇总 options 并校验键名唯一性。
 * 复用约定：消费 ModuleDefinition 契约，供启动期聚合器与单元测试直接使用。
 * 关键约束：配置键全项目唯一，冲突时抛错不静默去重；密钥类配置不在前端声明。
 */
import type { OptionDefinition } from '@packages/contracts'
import type { ModuleDefinition } from './types'

/** 收集模块配置项并校验键名唯一性 */
export function collectModuleOptionsFromDefinitions(modules: readonly ModuleDefinition[]): OptionDefinition[] {
    const result: OptionDefinition[] = []
    const seen = new Set<string>()
    for (const module of modules) {
        for (const option of module.options ?? []) {
            if (seen.has(option.key)) {
                throw new Error(`[register] 模块配置键重复：${option.key}`)
            }
            seen.add(option.key)
            result.push(option)
        }
    }
    return result
}
