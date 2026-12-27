/**
 * 约定式页面路径推导：把小模块的页面文件路径映射为路由路径。
 * 复用约定：小模块名作为一级路径，方括号目录映射为动态参数段。
 * 关键约束：路径必须匹配 modules/<套件>/<小模块>/pages/ 两层结构，非法路径直接抛错。
 */
const PAGE_PATH_PATTERN = /modules\/[^/]+\/([^/]+)\/pages\/(?:(.+)\/)?[^/]+Page\.tsx$/
const MODULE_NAME_PATTERN = /modules\/[^/]+\/([^/]+)\/pages\//
const DYNAMIC_SEGMENT_PATTERN = /^\[([^\]]+)\]$/

/** 从页面文件路径提取所属模块目录名 */
export function resolveModuleName(filePath: string): string {
    const matched = MODULE_NAME_PATTERN.exec(filePath.replace(/\\/g, '/'))
    if (!matched) {
        throw new Error(`[register] 无法从文件路径推导模块名称：${filePath}`)
    }
    return matched[1]
}

/** 把文件路径转成路由路径，方括号目录映射为动态参数段 */
export function resolvePagePath(filePath: string): string {
    const matched = PAGE_PATH_PATTERN.exec(filePath.replace(/\\/g, '/'))
    if (!matched) {
        throw new Error(`[register] 无法从文件路径推导页面路由：${filePath}`)
    }
    const [, moduleName, relativePath] = matched
    const segments = (relativePath ?? '')
        .split('/')
        .filter(Boolean)
        .map((segment) => {
            const dynamic = DYNAMIC_SEGMENT_PATTERN.exec(segment)
            return dynamic ? `:${dynamic[1]}` : segment
        })
    return ['', moduleName, ...segments].join('/')
}
