/**
 * 基座项目根解析：区分基座仓单布局与业务项目 cloudbaseone/ 嵌套布局。
 * 复用约定：scripts 与 apps/vite.config 共用，依据基座目录名与父级站点配置判定业务根。
 * 关键约束：仅当基座目录名为 cloudbaseone 且父级存在 cloudbaseone.config.ts 时识别为嵌套布局，
 * 避免把普通同名目录误判为业务项目的基座副本。
 */
import { existsSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/**
 * 解析业务项目根：基座仓自身返回 baseRoot，业务项目返回 baseRoot 的父目录。
 * @param {string} baseRoot 基座根目录（基座仓根或业务项目 cloudbaseone 目录）
 * @returns {string} 业务项目根目录绝对路径
 */
export function resolveProjectRoot(baseRoot: string): string {
    const parent = dirname(baseRoot)
    if (basename(baseRoot) === 'cloudbaseone' && existsSync(join(parent, 'cloudbaseone.config.ts'))) {
        return parent
    }
    return baseRoot
}
