/**
 * 内置模板目录读取：运行时从函数产物 templates/{name}/ 直接读取随部署发布的模板文件。
 * 复用约定：目录文件复用 package-guard 的统一校验（路径、大小、冲突、词法与预检），
 * 输出与 zip 包一致的 ValidatedTemplatePackage 结构。
 * 关键约束：模板名限安全字符集防目录穿越；模板目录随函数产物部署（function.config.ts assets 声明），
 * 本地与云端均以 process.cwd() 为基准，目录缺失时返回 null 由调用方决定错误口径。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { SITE_LIMITS } from './config'
import { validateTemplateFiles, type PackageFile } from './package-guard'
import { ContentRequestError } from '../response'

/** 函数产物中的内置模板根目录（随产物部署，相对工作目录） */
const BUILTIN_TEMPLATES_ROOT = 'public/templates'

/** 模板名安全字符集：防目录穿越与路径注入 */
const BUILTIN_NAME_PATTERN = /^[a-z][a-z0-9-]*$/i

/** 内置模板根目录下面板展示用的预览图：不属于模板内容，读取时排除 */
const PREVIEW_FILE = 'preview.jpg'

/** 递归收集目录下全部文件（相对路径 → 字节），跳过面板预览图 */
function collectFiles(root: string, base: string, collected: PackageFile[]): void {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
        const fullPath = path.join(root, entry.name)
        if (entry.isDirectory()) {
            collectFiles(fullPath, base, collected)
            continue
        }
        if (!entry.isFile() || (root === base && entry.name === PREVIEW_FILE)) continue
        collected.push({ path: path.relative(base, fullPath).split(path.sep).join('/'), data: new Uint8Array(readFileSync(fullPath)) })
    }
}

/** 列出内置模板名称：templates/ 下含 template.json 的一级目录 */
export function listBuiltinTemplateNames(): string[] {
    const root = path.join(process.cwd(), BUILTIN_TEMPLATES_ROOT)
    if (!existsSync(root)) return []
    return readdirSync(root, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && existsSync(path.join(root, entry.name, 'template.json')))
        .map((entry) => entry.name)
        .sort()
}

/** 读取并校验内置模板目录：名称不合法或目录缺失返回 null */
export function readBuiltinTemplate(name: string): { name: string; files: PackageFile[] } | null {
    if (!BUILTIN_NAME_PATTERN.test(name)) return null
    const root = path.join(process.cwd(), BUILTIN_TEMPLATES_ROOT, name)
    if (!existsSync(root) || !statSync(root).isDirectory()) return null
    const files: PackageFile[] = []
    collectFiles(root, root, files)
    return { name, files }
}

/** 读取并校验内置模板：输出与 zip 包一致的清单、模板文本与静态资源；缺失或校验失败抛 400 */
export function loadBuiltinTemplate(name: string): ReturnType<typeof validateTemplateFiles> {
    const read = readBuiltinTemplate(name)
    if (read === null) {
        throw new ContentRequestError(404, 'SITE_TEMPLATE_BUILTIN_MISSING', '内置模板不存在')
    }
    return validateTemplateFiles(read.files, SITE_LIMITS.templateMaxBytes, SITE_LIMITS.templateMaxFiles)
}
