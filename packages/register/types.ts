/**
 * 扩展注册契约：约定式页面的元数据、模块声明与聚合结果。
 * 复用约定：页面路径由文件结构推导，元数据就近声明，模块通过 defineModule 自描述。
 * 关键约束：同名模块与同路径页面视为冲突并抛错，不使用去重兜底，避免注册顺序不确定。
 */
import type { DashboardWidget } from '@apps/types/dashboard'
import type { FrontendRoute } from '@apps/types/register'
import type { FileModuleDefinition, OptionDefinition } from '@packages/contracts'
import type { ComponentType } from 'react'

/** 页面元数据：约定式页面的标题、分组与权限 */
export interface PageMeta {
    title: string
    path?: string
    group?: string
    permission?: string
    menuOrder?: number
    isMenu?: boolean
    hidden?: boolean
}

/** 模块声明：扩展层的自描述单元 */
export interface ModuleDefinition {
    name: string
    /** 业务模块 PostgreSQL schema；未声明、null、空串或空白时回退大模块 schema，再回退 PG_SCHEMA */
    schema?: string | null
    group?: { key: string; title: string; order?: number }
    routes?: FrontendRoute[]
    anonymousRoutes?: FrontendRoute[]
    widgets?: DashboardWidget[]
    options?: readonly OptionDefinition[]
    fileModules?: readonly FileModuleDefinition[]
}

/** 大模块声明：每个 modules/<group>/module.ts 声明该大模块下的小模块清单 */
export interface ModuleGroupDefinition {
    name: string
    /** 大模块级 SQL 的 PostgreSQL schema；未声明、null、空串或空白时回退 PG_SCHEMA */
    schema?: string | null
    modules: readonly ModuleDefinition[]
}

/** 聚合结果：供路由构建与 Context 分发使用的注册内容 */
export interface AggregatedRegister {
    routes: FrontendRoute[]
    anonymousRoutes: FrontendRoute[]
    menuGroups: Array<{ key: string; title: string; order?: number }>
    widgets: DashboardWidget[]
    moduleOptions: readonly OptionDefinition[]
    fileModules: readonly FileModuleDefinition[]
}

/** 约定式页面模块：组件加载器与就近元数据 */
export interface PageModule {
    path: string
    component: () => Promise<{ default: ComponentType }>
    meta: PageMeta
}
