/**
 * CloudBase 底座初始化：建立环境文件与随机密钥，并串行执行建表、构建与部署。
 * 复用约定：以根 .env.example 为模板补齐 .env，建表复用 scripts/db.ts，构建部署复用 cloudfunctionone cbf CLI。
 * 关键约束：已有配置值绝不覆盖；缺用户提供的密钥时 fail-fast 且不进入云端写入；日志只列键名不回显值。
 */
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ENV_PATH = join(ROOT_DIR, '.env')
const ENV_LOCAL_PATH = join(ROOT_DIR, '.env.local')
const ENV_TEMPLATE_PATH = join(ROOT_DIR, '.env.example')
const DB_SCRIPT_PATH = join(ROOT_DIR, 'scripts', 'db.ts')
const CBF_ENTRY_PATH = join(ROOT_DIR, 'node_modules', 'cloudfunctionone', 'packages', 'cli', 'src', 'index.mjs')
const ENV_LINE_PATTERN = /^\s*([A-Z][A-Z0-9_]*)\s*=(.*)$/u
const PUBLISHABLE_KEY_NAME = 'VITE_PUBLISHABLE_KEY'
const ENV_LOCAL_HEADER = '# CloudBase Web SDK publishable key（公开凭证，供浏览器端 SDK 初始化）'

/** 随机密钥格式：32 字节 base64 或 64 位十六进制 */
export type SecretKind = 'base64-32' | 'hex-32'

/** 自动生成随机值的环境变量及格式 */
export const SECRET_KINDS: Readonly<Record<string, SecretKind | undefined>> = {
    AUTH_SESSION_KEY: 'base64-32',
    CSRF_TOKEN_SECRET: 'hex-32',
    OPTIONS_ENCRYPTION_KEY: 'base64-32',
    OPTIONS_ADMIN_KEY: 'hex-32',
    CLOUDBASE_MASTER_KEY: 'base64-32',
    CLOUDBASE_MASTER_KEY_NEXT: 'base64-32',
}

/** 必须由用户提供的外部配置及获取方式提示 */
export const REQUIRED_EXTERNAL_KEYS: Readonly<Record<string, string | undefined>> = {
    CLOUDBASE_ENV_ID: 'CloudBase 环境 ID（MCP queryEnv 或控制台）',
    CLOUDBASE_APIKEY: '服务端 API Key（MCP manageAppAuth createApiKey，keyType=api_key）',
    VITE_PUBLISHABLE_KEY: 'Web SDK publishable key（MCP ensurePublishableKey 或控制台，写入 .env.local）',
}

/** 未配置时拒绝继续执行的必要变量清单（含随机密钥与默认地域） */
export const REQUIRED_RUNTIME_KEYS: readonly string[] = [
    'CLOUDBASE_ENV_ID',
    'CLOUDBASE_REGION',
    'CLOUDBASE_APIKEY',
    PUBLISHABLE_KEY_NAME,
    'AUTH_SESSION_KEY',
    'CSRF_TOKEN_SECRET',
    'OPTIONS_ENCRYPTION_KEY',
    'OPTIONS_ADMIN_KEY',
    'CLOUDBASE_MASTER_KEY',
]

/** .env 模板合并结果 */
export interface EnvMergeResult {
    content: string
    addedKeys: string[]
    generatedKeys: string[]
}

/** 生成指定格式的随机密钥 */
export function createSecret(kind: SecretKind): string {
    const bytes = randomBytes(32)
    return kind === 'base64-32' ? bytes.toString('base64') : bytes.toString('hex')
}

/** 解析 .env 文本为键值映射，忽略注释与非法行；同名键以后出现为准 */
export function parseEnvValues(content: string): Record<string, string> {
    const values: Record<string, string> = {}
    for (const line of content.split(/\r?\n/u)) {
        const match = ENV_LINE_PATTERN.exec(line)
        if (match === null) continue
        const key = match[1] ?? ''
        if (key.length === 0) continue
        values[key] = (match[2] ?? '').trim()
    }
    return values
}

/** 读取单行键名，非环境变量行返回 null */
function readLineKey(line: string): string | null {
    const match = ENV_LINE_PATTERN.exec(line)
    return match === null ? null : (match[1] ?? null)
}

/** 去掉尾部空行并保证单个换行结尾 */
function normalizeContent(lines: readonly string[]): string {
    const copy = [...lines]
    while (copy.length > 0 && copy[copy.length - 1] === '') copy.pop()
    return `${copy.join('\n')}\n`
}

/** 合并 .env 模板：只追加缺失键、只填充空的随机密钥，已有值不覆盖 */
export function mergeEnvTemplate(existingContent: string, templateContent: string): EnvMergeResult {
    const lines = existingContent.length === 0 ? [] : existingContent.split(/\r?\n/u)
    const values = parseEnvValues(existingContent)
    const addedKeys: string[] = []
    const generatedKeys: string[] = []
    for (const templateLine of templateContent.split(/\r?\n/u)) {
        const match = ENV_LINE_PATTERN.exec(templateLine)
        if (match === null) continue
        const key = match[1] ?? ''
        if (key.length === 0) continue
        if (key === PUBLISHABLE_KEY_NAME) continue
        const secretKind = SECRET_KINDS[key]
        if (!Object.hasOwn(values, key)) {
            const value = secretKind === undefined ? (match[2] ?? '').trim() : createSecret(secretKind)
            lines.push(`${key}=${value}`)
            values[key] = value
            addedKeys.push(key)
            if (secretKind !== undefined) generatedKeys.push(key)
            continue
        }
        if (secretKind !== undefined && (values[key] ?? '') === '') {
            const value = createSecret(secretKind)
            const index = lines.findIndex((line) => readLineKey(line) === key)
            if (index >= 0) lines[index] = `${key}=${value}`
            values[key] = value
            generatedKeys.push(key)
        }
    }
    return { content: normalizeContent(lines), addedKeys, generatedKeys }
}

/** 组装 .env.local 内容：保留已有配置，仅确保 publishable key 行存在并可回填已知值 */
export function buildEnvLocalContent(existingContent: string | null, fallbackValue: string): string {
    const isBlank = existingContent === null || existingContent.trim().length === 0
    const lines = isBlank ? [ENV_LOCAL_HEADER, `${PUBLISHABLE_KEY_NAME}=`] : (existingContent ?? '').split(/\r?\n/u)
    const values = parseEnvValues(lines.join('\n'))
    if (!Object.hasOwn(values, PUBLISHABLE_KEY_NAME)) {
        lines.push(`${PUBLISHABLE_KEY_NAME}=${fallbackValue}`)
        return normalizeContent(lines)
    }
    if ((values[PUBLISHABLE_KEY_NAME] ?? '') === '' && fallbackValue.length > 0) {
        const index = lines.findIndex((line) => readLineKey(line) === PUBLISHABLE_KEY_NAME)
        if (index >= 0) lines[index] = `${PUBLISHABLE_KEY_NAME}=${fallbackValue}`
    }
    return normalizeContent(lines)
}

/** 找出缺失或为空的配置键，进程环境变量可作为兜底输入 */
export function findMissingKeys(
    values: Readonly<Record<string, string>>,
    keys: readonly string[],
    env: Readonly<Record<string, string | undefined>> = {},
): string[] {
    return keys.filter((key) => {
        const fromValues = (values[key] ?? '').trim()
        const fromEnv = (env[key] ?? '').trim()
        return fromValues.length === 0 && fromEnv.length === 0
    })
}

/** 子进程超时上限：与框架 runScript 保持一致，避免部署命令无限挂起 */
const SUBPROCESS_TIMEOUT_MS = 120_000

/** 执行 Node 子进程；超时或非零退出码抛出中文错误 */
function runNode(label: string, args: readonly string[]): void {
    const result = spawnSync(process.execPath, args, {
        cwd: ROOT_DIR,
        stdio: 'inherit',
        timeout: SUBPROCESS_TIMEOUT_MS,
    })
    if (result.error !== undefined) throw result.error
    if (result.signal !== null) {
        throw new Error(`${label} 超时（超过 ${String(SUBPROCESS_TIMEOUT_MS / 1000)} 秒）`)
    }
    if (result.status !== 0) {
        throw new Error(`${label} 失败（退出码 ${String(result.status ?? 'unknown')}）`)
    }
}

/** 主流程：环境文件初始化 → 缺项校验 → 建表 → 构建 → 自检 → 部署 */
async function main(): Promise<void> {
    const template = readFileSync(ENV_TEMPLATE_PATH, 'utf8')
    const existingEnv = existsSync(ENV_PATH) ? readFileSync(ENV_PATH, 'utf8') : ''
    const envResult = mergeEnvTemplate(existingEnv, template)
    writeFileSync(ENV_PATH, envResult.content, 'utf8')
    const envValues = parseEnvValues(envResult.content)

    const existingLocal = existsSync(ENV_LOCAL_PATH) ? readFileSync(ENV_LOCAL_PATH, 'utf8') : null
    const localContent = buildEnvLocalContent(existingLocal, envValues[PUBLISHABLE_KEY_NAME] ?? '')
    writeFileSync(ENV_LOCAL_PATH, localContent, 'utf8')
    const mergedValues: Record<string, string> = {
        ...envValues,
        ...parseEnvValues(localContent),
    }

    console.log('[cloudbase:init] 已准备 .env 与 .env.local（已有配置不会被覆盖）')
    if (envResult.addedKeys.length > 0) {
        console.log(`[cloudbase:init] .env 补齐模板键：${envResult.addedKeys.join('、')}`)
    }
    if (envResult.generatedKeys.length > 0) {
        console.log(`[cloudbase:init] .env 已生成随机密钥：${envResult.generatedKeys.join('、')}`)
    }

    const missing = findMissingKeys(mergedValues, REQUIRED_RUNTIME_KEYS, process.env)
    if (missing.length > 0) {
        console.error('[cloudbase:init] 配置未完成，已停止（未执行建表与部署）。请补充以下项后重试：')
        for (const key of missing) {
            const hint = REQUIRED_EXTERNAL_KEYS[key] ?? '请检查 .env.example 模板与 .env 中的取值'
            console.error(`  - ${key}：${hint}`)
        }
        process.exitCode = 1
        return
    }

    if (!existsSync(CBF_ENTRY_PATH)) {
        throw new Error('未找到 cloudfunctionone CLI，请先执行 pnpm install')
    }

    const hasPgDsn = (mergedValues['PG_DSN'] ?? '').trim().length > 0 ||
        (process.env['PG_DSN'] ?? '').trim().length > 0
    if (!hasPgDsn) {
        console.log(
            '[cloudbase:init] 未配置 PG_DSN（共享 PG 不支持 TCP 直连），跳过本地建表；' +
            '请确保已通过 CloudBase MCP 应用 database/migrations 中的迁移',
        )
    }

    const steps: ReadonlyArray<{ label: string; args: readonly string[] }> = [
        ...(hasPgDsn ? [{ label: '数据库建表与种子', args: [DB_SCRIPT_PATH, 'create'] }] : []),
        { label: '构建云函数', args: [CBF_ENTRY_PATH, 'build'] },
        { label: '产物自检', args: [CBF_ENTRY_PATH, 'verify'] },
        { label: '部署 auth 云函数', args: [CBF_ENTRY_PATH, 'deploy', '--only', 'auth'] },
        { label: '部署 options 云函数', args: [CBF_ENTRY_PATH, 'deploy', '--only', 'options'] },
        { label: '部署 content 云函数', args: [CBF_ENTRY_PATH, 'deploy', '--only', 'content'] },
        { label: '部署 system 云函数', args: [CBF_ENTRY_PATH, 'deploy', '--only', 'system'] },
        { label: '部署 auditor 云函数', args: [CBF_ENTRY_PATH, 'deploy', '--only', 'auditor'] },
    ]
    for (const step of steps) {
        console.log(`\n[cloudbase:init] -> ${step.label}`)
        runNode(step.label, step.args)
    }
    console.log('\n[cloudbase:init] 完成：auth、options、content、system 与 auditor 云函数构建与部署已执行')
}

const entry = process.argv[1]
const isMain = entry !== undefined && resolve(entry) === fileURLToPath(import.meta.url)

if (isMain) {
    void main().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        console.error(`[cloudbase:init] 执行失败: ${message}`)
        process.exitCode = 1
    })
}
