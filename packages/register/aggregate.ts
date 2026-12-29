/**
 * 约定式注册聚合器：扫描已启用套件下小模块的页面与声明，生成统一注册内容。
 * 复用约定：页面组件走懒加载，同名元数据文件同步收集，模块声明自带分组与小部件；按 groups 与 enabledModules 过滤。
 * 关键约束：页面必须有同名元数据、模块名必须唯一、路径必须唯一，冲突时启动期抛错不静默跳过。
 */
import type { DashboardWidget } from '@apps/types/dashboard'
import type { FrontendRoute } from '@apps/types/register'
import { BASE_FILE_MODULES } from '@packages/contracts'
import type { FileModuleDefinition } from '@packages/contracts'
import { collectModuleOptionsFromDefinitions } from './module-options'
import { resolveModuleName, resolvePagePath } from './resolve-path'
import type { AggregatedRegister, ModuleDefinition, ModuleGroupDefinition, PageMeta } from './types'
import type { ComponentType } from 'react'

const GROUP_PATTERN = /modules\/([^/]+)\/(?:module\.ts|[^/]+\/pages\/)/
const GROUP_MODULE_DIR_PATTERN = /modules\/([^/]+)\/module\.ts$/
const pageComponents = import.meta.glob<{ default: ComponentType }>('@modules/*/*/pages/**/*Page.tsx')
const pageMetas = import.meta.glob<PageMeta>('@modules/*/*/pages/**/*.page.ts', { eager: true })
const moduleGroupDefinitions = import.meta.glob<ModuleGroupDefinition>('@modules/*/module.ts', { eager: true })

/** 判断文件路径所属大模块套件是否已启用；未传套件列表时不过滤 */
function isGroupEnabled(filePath: string, enabledGroups?: readonly string[]): boolean {
    if (!enabledGroups) return true
    const matched = GROUP_PATTERN.exec(filePath.replace(/\\/g, '/'))
    return matched !== null && enabledGroups.includes(matched[1])
}

/** 收集约定式页面：组件加载器与就近元数据按路径配对，按套件与启用列表过滤 */
export function collectPages(enabledNames?: string[], enabledGroups?: readonly string[]): FrontendRoute[] {
    const paths = new Set<string>()
    const entries = Object.entries(pageComponents).filter(([filePath]) => isGroupEnabled(filePath, enabledGroups))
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

/**
 * 展开大模块声明：校验大模块名与目录一致、小模块名全局唯一，并按套件与启用列表过滤。
 * @param groups 大模块目录名与声明
 * @param enabledNames 启用的小模块名列表；空或省略表示不限
 * @param enabledGroups 启用的套件列表；省略表示不限
 */
export function flattenModuleGroups(
    groups: ReadonlyArray<{ dir: string; definition: ModuleGroupDefinition }>,
    enabledNames?: string[],
    enabledGroups?: readonly string[],
): ModuleDefinition[] {
    const modules: ModuleDefinition[] = []
    const seen = new Set<string>()
    for (const { dir, definition } of groups) {
        if (definition.name !== dir) {
            throw new Error(`[register] 大模块声明名称与目录不一致：${definition.name} / ${dir}`)
        }
        if (enabledGroups && !enabledGroups.includes(dir)) continue
        for (const module of definition.modules) {
            if (seen.has(module.name)) {
                throw new Error(`[register] 模块名称重复：${module.name}`)
            }
            seen.add(module.name)
            modules.push(module)
        }
    }
    if (!enabledNames || enabledNames.length === 0) return modules
    return modules.filter((module) => enabledNames.includes(module.name))
}

/** 收集模块声明：从大模块统一的 module.ts 展开并按启用列表过滤 */
export function collectModules(enabledNames?: string[], enabledGroups?: readonly string[]): ModuleDefinition[] {
    const groups = Object.entries(moduleGroupDefinitions).map(([filePath, entry]) => {
        const matched = GROUP_MODULE_DIR_PATTERN.exec(filePath.replace(/\\/g, '/'))
        if (!matched) {
            throw new Error(`[register] 大模块声明路径不符合 modules/<group>/module.ts：${filePath}`)
        }
        return { dir: matched[1] ?? '', definition: entry.default }
    })
    return flattenModuleGroups(groups, enabledNames, enabledGroups)
}

/** 收集模块声明的文件归属目录并校验与基座内置模块的唯一性 */
export function collectModuleFileModules(modules: readonly ModuleDefinition[]): FileModuleDefinition[] {
    const result: FileModuleDefinition[] = []
    const seen = new Set<string>(BASE_FILE_MODULES.map((item) => item.key))
    for (const module of modules) {
        for (const fileModule of module.fileModules ?? []) {
            if (seen.has(fileModule.key)) {
                throw new Error(`[register] 文件归属模块重复：${fileModule.key}`)
            }
            seen.add(fileModule.key)
            result.push(fileModule)
        }
    }
    return result
}

/** 收集模块声明的仪表盘小部件：按 id 校验唯一性，冲突时抛错不静默跳过 */
export function collectWidgets(modules: readonly ModuleDefinition[]): DashboardWidget[] {
    const widgets: DashboardWidget[] = []
    const widgetIds = new Set<string>()
    for (const module of modules) {
        for (const widget of module.widgets ?? []) {
            if (widgetIds.has(widget.id)) {
                throw new Error(`[register] 仪表盘小部件 id 重复：${widget.id}`)
            }
            widgetIds.add(widget.id)
            widgets.push(widget)
        }
    }
    return widgets
}

/** 聚合注册内容：页面路由、模块补充路由、菜单分组、小部件、模块配置项与文件归属目录 */
export function buildAggregatedRegister(
    enabledNames?: string[],
    enabledGroups?: readonly string[],
): AggregatedRegister {
    const modules = collectModules(enabledNames, enabledGroups)
    if (enabledNames && enabledNames.length > 0) {
        const discovered = collectModules(undefined, enabledGroups)
        const available = new Set(discovered.map((module) => module.name))
        const unknown = enabledNames.filter((name) => !available.has(name))
        if (unknown.length > 0) {
            throw new Error(`[register] 启用的小模块不在 groups 中或未发现：${unknown.join('、')}`)
        }
    }
    const routes = collectPages(enabledNames, enabledGroups)
    const anonymousRoutes: FrontendRoute[] = []
    const usedPaths = new Set(routes.map((route) => route.path))
    const menuGroups: AggregatedRegister['menuGroups'] = []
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
        for (const route of module.anonymousRoutes ?? []) {
            if (usedPaths.has(route.path)) {
                throw new Error(`[register] 页面路由重复：${route.path}`)
            }
            usedPaths.add(route.path)
            anonymousRoutes.push(route)
        }
    })

    return {
        routes,
        anonymousRoutes,
        menuGroups,
        widgets: collectWidgets(modules),
        moduleOptions: collectModuleOptionsFromDefinitions(modules),
        fileModules: collectModuleFileModules(modules),
    }
}
