/**
 * 文件模块声明：启用后在后台注册文件菜单分组，页面由约定式扫描自动发现。
 * 复用约定：模块声明经 defineModule 校验名称，菜单分组与 seeds/0012_file_menu_seed.sql 一致。
 * 关键约束：模块名 file 与目录名一致；页面权限码统一取 file.contracts.ts。
 */
import { defineModule } from '@packages/register/define-module'
import type { ModuleDefinition } from '@packages/register/types'

export default defineModule({
    name: 'file',
    group: { key: 'file', title: '文件', order: 55 },
} satisfies ModuleDefinition)
