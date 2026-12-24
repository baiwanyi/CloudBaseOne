/**
 * 约定式注册聚合器：扫描扩展模块的页面与声明，生成统一注册内容。
 * 复用约定：页面组件走懒加载，同名元数据文件同步收集，模块声明自带分组与小部件。
 * 关键约束：页面必须有同名元数据、模块名必须唯一、路径必须唯一，冲突时启动期抛错不静默跳过。
 */
import type { DashboardWidget } from '@apps/types/dashboard'
import type { FrontendRoute } from '@apps/types/register'
import { collectModuleOptionsFromDefinitions } from './module-options'
import { resolveModuleName, resolvePagePath } from './resolve-path'
import type { AggregatedRegister, ModuleDefinition, PageMeta } from './types'
import type { ComponentType } from 'react'

const pageComponents = import.meta.glob<{ default: ComponentType }>('@modules/*/pages/**/*Page.tsx')
const pageMetas = import.meta.glob<PageMeta>('@modules/*/pages/**/*.page.ts', { eager: true })
const moduleDefinitions = import.meta.glob<ModuleDefinition>(
    '@modules/*/module.ts',
    { eager: true },
)

/** 收集约定式页面：组件加载器与就近元数据按路径配对，按启用列表过滤 */
export function collectPages(enabledNames?: string[]): FrontendRoute[] {
    const paths = new Set<string>()
    const entries = Object.entries(pageComponents)
    const filtered =
        enabledNames && enabledNames.length > 0
            ? entries.filter(([filePath]) => enabledNames.includes(resolveModuleName(filePath)))
            : entries
    return filtered.map(([filePath, component]) => {
        const metaPath = filePath.replace(/Page\.tsx$/, '.page.ts')
        const metaModule = pageMetas[metaPath]
        if (!metaModule) {
            throw new Error(`[register] 页面缺少元数据文件：${metaPath}`)
        }
        const meta = metaModule.default
        const path = meta.path ?? resolvePagePath(filePath)
        if (paths.has(path)) {
            throw new Error(`[register] 页面路由重复：${path}`)
        }
        paths.add(path)
        return {
            path,
            title: meta.title,
            component,
            ...(meta.group ? { group: meta.group } : {}),
            ...(meta.permission ? { permission: meta.permission } : {}),
            ...(meta.menuOrder !== undefined ? { menuOrder: meta.menuOrder } : {}),
            ...(meta.isMenu !== undefined ? { isMenu: meta.isMenu } : {}),
            ...(meta.hidden !== undefined ? { hidden: meta.hidden } : {}),
        }
    })
}

/** 收集模块声明：按名称校验唯一性并按启用列表过滤 */
export function collectModules(enabledNames?: string[]): ModuleDefinition[] {
    const seen = new Set<string>()
    const modules = Object.values(moduleDefinitions).map((entry) => entry.default)
    modules.forEach((module) => {
        if (seen.has(module.name)) {
            throw new Error(`[register] 模块名称重复：${module.name}`)
        }
        seen.add(module.name)
    })
    if (!enabledNames || enabledNames.length === 0) return modules
    return modules.filter((module) => enabledNames.includes(module.name))
}

/** 聚合注册内容：页面路由、模块补充路由、菜单分组、小部件与模块配置项 */
export function buildAggregatedRegister(enabledNames?: string[]): AggregatedRegister {
    const modules = collectModules(enabledNames)
    const routes = collectPages(enabledNames)
    const menuGroups: AggregatedRegister['menuGroups'] = []
    const widgets: DashboardWidget[] = []
    const groupKeys = new Set<string>()

    modules.forEach((module) => {
        if (module.group) {
            if (groupKeys.has(module.group.key)) {
                throw new Error(`[register] 菜单分组重复：${module.group.key}`)
            }
            groupKeys.add(module.group.key)
            menuGroups.push(module.group)
        }
        routes.push(...(module.routes ?? []))
        widgets.push(...(module.widgets ?? []))
    })

    return {
        routes,
        menuGroups,
        widgets,
        moduleOptions: collectModuleOptionsFromDefinitions(modules),
    }
}
