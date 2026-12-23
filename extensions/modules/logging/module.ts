/**
 * 日志审计扩展模块：提供日志控制台页面的约定式注册入口。
 * 复用约定：通过 defineModule 声明模块名，页面由 pages 目录约定式扫描接入，菜单分组由页面元数据声明。
 * 关键约束：模块名须唯一，且不与已有系统管理分组重复声明；页面级权限由同名 .page.ts 声明。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'logging',
} satisfies ModuleDefinition)
