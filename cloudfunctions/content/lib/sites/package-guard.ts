/**
 * 模板包与独立页面包安全校验：路径穿越、大小写冲突、zip 炸弹、符号链接与脚本约束。
 * 复用约定：与 html-renderer 共享模板语法预检；解包结果统一为对象键与字节映射，供存储层写入。
 * 关键约束：站点保留路径禁止写入；内联脚本、事件属性与服务端脚本一律拒绝；页面包默认拒绝相对资源路径。
 */
import type { SiteTemplateManifest } from '@packages/contracts'
import { precheckTemplates } from './html-renderer'
import { extractZip, type ZipEntry } from './zip'
import { ContentRequestError } from '../response'

const FORBIDDEN_EXT = /\.(php|jsp|jspx|asp|aspx|exe|sh|bat|cmd|ps1|dll|so)$/i
const ALLOWED_PAGE_FILES = new Set(['index.html', 'archive.html', 'post.html', 'page.html', '404.html'])
const KNOWN_REQUIRED_VARS = new Set([
    'title', 'description', 'keywords', 'author', 'logo', 'menu', 'footer', 'ogImage',
    'site.title', 'site.description', 'site.keywords', 'site.author', 'site.baseUrl',
])
const INLINE_SCRIPT = /<script\b/i
const EVENT_ATTR = /\son[a-z]+\s*=/i
const RELATIVE_ATTR = /\b(?:src|href)\s*=\s*"([^"]*)"/gi

export interface PackageFile {
    readonly path: string
    readonly data: Uint8Array
}

export interface ValidatedTemplatePackage {
    readonly manifest: SiteTemplateManifest
    readonly templates: Readonly<Record<string, string>>
    readonly assets: readonly PackageFile[]
    readonly precheckPassed: boolean
    readonly precheckChecks: readonly { name: string; passed: boolean; message: string }[]
}

export interface ValidatedPagePackage {
    readonly html: string
    readonly assets: readonly PackageFile[]
}

function fail(code: string, message: string): never {
    throw new ContentRequestError(400, code, message)
}

/** 校验对象键：按段白名单，禁止穿越、反斜杠、控制字符、空段与隐藏文件 */
export function validateObjectPath(path: string): string {
    if (path.length === 0 || path.length > 512 || path.includes('\\') || path.includes('\0')) {
        fail('SITE_PACKAGE_PATH_INVALID', '对象路径不合法')
    }
    const segments = path.split('/')
    for (const segment of segments) {
        if (segment.length === 0 || segment.startsWith('.') || !/^[A-Za-z0-9_@+~-]+(?:\.[A-Za-z0-9_@+~-]+)*$/.test(segment)) {
            fail('SITE_PACKAGE_PATH_INVALID', `对象路径段不合法：${path}`)
        }
    }
    return path
}

function checkHtmlSafety(html: string, label: string): void {
    if (INLINE_SCRIPT.test(html)) fail('SITE_PACKAGE_SCRIPT_FORBIDDEN', `${label} 禁止内联 script 标签`)
    if (EVENT_ATTR.test(html)) fail('SITE_PACKAGE_SCRIPT_FORBIDDEN', `${label} 禁止 on* 事件属性`)
}

function validateEntries(bytes: Uint8Array, maxBytes: number, maxFiles: number): PackageFile[] {
    if (bytes.length > maxBytes) fail('SITE_PACKAGE_TOO_LARGE', '上传包超过大小上限')
    const entries: ZipEntry[] = extractZip(bytes, maxBytes, maxBytes * 2)
    if (entries.length > maxFiles) fail('SITE_PACKAGE_TOO_MANY_FILES', '上传包文件数超过上限')
    const seen = new Set<string>()
    const files: PackageFile[] = []
    for (const entry of entries) {
        if (entry.isDirectory) continue
        const unixMode = (entry.externalAttributes >>> 16) & 0o170000
        if (unixMode === 0o120000) fail('SITE_PACKAGE_SYMLINK', '压缩包禁止包含符号链接')
        const path = validateObjectPath(entry.path)
        const lower = path.toLowerCase()
        if (seen.has(lower)) fail('SITE_PACKAGE_CASE_CONFLICT', `压缩包存在大小写冲突路径：${path}`)
        seen.add(lower)
        if (FORBIDDEN_EXT.test(path)) fail('SITE_PACKAGE_EXT_FORBIDDEN', `压缩包包含禁止的文件类型：${path}`)
        files.push({ path, data: entry.data })
    }
    return files
}

/** 校验模板文件集合的路径、冲突与禁止类型（zip 与目录两种来源共用） */
function validateTemplateEntries(files: readonly PackageFile[], maxBytes: number, maxFiles: number): readonly PackageFile[] {
    if (files.length > maxFiles) fail('SITE_PACKAGE_TOO_MANY_FILES', '模板文件数超过上限')
    const totalBytes = files.reduce((sum, file) => sum + file.data.length, 0)
    if (totalBytes > maxBytes) fail('SITE_PACKAGE_TOO_LARGE', '模板文件总大小超过上限')
    const seen = new Set<string>()
    for (const file of files) {
        validateObjectPath(file.path)
        const lower = file.path.toLowerCase()
        if (seen.has(lower)) fail('SITE_PACKAGE_CASE_CONFLICT', `模板存在大小写冲突路径：${file.path}`)
        seen.add(lower)
        if (FORBIDDEN_EXT.test(file.path)) fail('SITE_PACKAGE_EXT_FORBIDDEN', `模板包含禁止的文件类型：${file.path}`)
    }
    return files
}

function readText(data: Uint8Array): string {
    return new TextDecoder('utf-8').decode(data)
}

/** 校验模板文件集合并输出 manifest、模板文本与静态资源（zip 与目录两种来源共用） */
export function validateTemplateFiles(files: readonly PackageFile[], maxBytes: number, maxFiles: number): ValidatedTemplatePackage {
    const checked = validateTemplateEntries(files, maxBytes, maxFiles)
    const byPath = new Map(checked.map((file) => [file.path, file.data]))
    const manifestBytes = byPath.get('template.json')
    if (manifestBytes === undefined) fail('SITE_PACKAGE_ENTRY_MISSING', '模板包缺少 template.json')

    let parsed: unknown
    try {
        parsed = JSON.parse(readText(manifestBytes))
    } catch {
        fail('SITE_PACKAGE_MANIFEST_INVALID', 'template.json 不是合法 JSON')
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        fail('SITE_PACKAGE_MANIFEST_INVALID', 'template.json 必须是对象')
    }
    const raw = parsed as Record<string, unknown>
    if (raw['schemaVersion'] !== 1) fail('SITE_PACKAGE_MANIFEST_INVALID', '仅支持 schemaVersion=1 的模板')
    const pages = raw['pages']
    if (typeof pages !== 'object' || pages === null || Array.isArray(pages)) {
        fail('SITE_PACKAGE_MANIFEST_INVALID', 'pages 必须是对象')
    }
    for (const [key, value] of Object.entries(pages as Record<string, unknown>)) {
        if (!['index', 'archive', 'post', 'page', 'notFound'].includes(key) || typeof value !== 'string' || !ALLOWED_PAGE_FILES.has(value)) {
            fail('SITE_PACKAGE_MANIFEST_INVALID', `页面映射不合法：${key}`)
        }
    }
    const requiredVars = Array.isArray(raw['requiredVars']) ? raw['requiredVars'] : []
    for (const variable of requiredVars) {
        if (typeof variable !== 'string' || !KNOWN_REQUIRED_VARS.has(variable)) {
            fail('SITE_PACKAGE_MANIFEST_INVALID', `requiredVars 包含未知变量：${String(variable)}`)
        }
    }
    if (byPath.get('index.html') === undefined) fail('SITE_PACKAGE_ENTRY_MISSING', '模板包缺少 index.html')

    const templates: Record<string, string> = {}
    const assets: PackageFile[] = []
    for (const file of checked) {
        if (file.path === 'template.json') continue
        if (file.path.endsWith('.html')) {
            const html = readText(file.data)
            checkHtmlSafety(html, file.path)
            templates[file.path] = html
        } else if (file.path.startsWith('assets/') || file.path.startsWith('partials/')) {
            assets.push(file)
        } else {
            fail('SITE_PACKAGE_EXT_FORBIDDEN', `模板包包含不允许的文件：${file.path}`)
        }
    }
    const precheck = precheckTemplates(templates)
    const manifest: SiteTemplateManifest = {
        schemaVersion: 1,
        name: typeof raw['name'] === 'string' ? raw['name'] : '',
        version: typeof raw['version'] === 'string' ? raw['version'] : '',
        pages: (pages as Record<string, string>),
        requiredVars: requiredVars as string[],
        assets: typeof raw['assets'] === 'string' ? raw['assets'] : 'assets/',
        defaults: typeof raw['defaults'] === 'object' && raw['defaults'] !== null && !Array.isArray(raw['defaults'])
            ? (raw['defaults'] as Record<string, string>)
            : undefined,
    }
    return {
        manifest,
        templates,
        assets,
        precheckPassed: precheck.passed,
        precheckChecks: precheck.checks,
    }
}

/** 校验 zip 形式的模板包：解包后走统一的文件集合校验 */
export function validateTemplatePackage(bytes: Uint8Array, maxBytes: number, maxFiles: number): ValidatedTemplatePackage {
    return validateTemplateFiles(validateEntries(bytes, maxBytes, maxFiles), maxBytes, maxFiles)
}

/** 校验独立页面包；injectBase 为真时注入 <base href>，否则拒绝相对资源路径 */
export function validatePagePackage(
    bytes: Uint8Array,
    maxBytes: number,
    maxFiles: number,
    injectBase: boolean,
    publicId: string,
): ValidatedPagePackage {
    const files = validateEntries(bytes, maxBytes, maxFiles)
    const index = files.find((file) => file.path === 'index.html')
    if (index === undefined) fail('SITE_PACKAGE_ENTRY_MISSING', '页面包缺少 index.html')
    let html = readText(index.data)
    checkHtmlSafety(html, '页面包')
    if (!injectBase) {
        for (const match of html.matchAll(RELATIVE_ATTR)) {
            const url = (match[1] ?? '').trim()
            if (url === '' || url.startsWith('#') || url.startsWith('/') || /^[a-z][a-z0-9+.-]*:/i.test(url)) continue
            fail('SITE_PAGE_RELATIVE_ASSET', '独立页面包含相对资源路径，请改用绝对路径或勾选注入 base')
        }
    } else if (!/<base\s+href\s*=/i.test(html)) {
        html = html.replace(/<head\b[^>]*>/i, (tag) => `${tag}<base href="/p/${publicId}/" />`)
    }
    const assets = files.filter((file) => file.path !== 'index.html')
    return { html, assets }
}
