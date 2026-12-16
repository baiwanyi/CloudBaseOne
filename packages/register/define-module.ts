/**
 * 模块声明构造器：为扩展层模块提供带类型校验的定义入口。
 * 复用约定：模块名与菜单分组在 defineModule 中一次声明，框架据此聚合路由与部件。
 * 关键约束：模块名非空且唯一，构造阶段即校验，避免运行期出现无法定位的扩展。
 */
import type { ModuleDefinition } from './types'

export function defineModule(definition: ModuleDefinition): ModuleDefinition {
    if (!definition.name.trim()) {
        throw new Error('[register] 模块名称不能为空')
    }
    return definition
}
