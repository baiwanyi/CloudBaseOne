/**
 * PostgreSQL 数据库命令：执行底座与已启用套件（含大模块级与小模块级）的迁移和种子。
 * 复用约定：pg 驱动经项目根 node_modules 的 cloudsdkone 解析，站点配置读取项目根 cloudbaseone.config.ts，
 * 读取根 .env 的 PG_DSN、PG_SSL_CA 与 PG_SCHEMA（默认 cbos）。
 * 关键约束：迁移在事务内执行并写入 <PG_SCHEMA>.schema_migrations；文件名冲突显式报错；种子幂等可重复执行；不打印连接串与密码。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { resolveProjectRoot } from './lib/project-roots.ts'
import { quotePgSchema, renderPgSql, resolvePgSchema } from './pg-schema.ts'

/** 命令动作 */
export type DbAction = 'create' | 'sync'

/** PostgreSQL 客户端最小接口 */
interface PgClientLike {
    connect: () => Promise<void>
    query: (text: string, params?: readonly unknown[]) => Promise<unknown>
    end: () => Promise<void>
}

/** PostgreSQL 连接配置 */
interface PgConfigLike {
    connectionString: string
    ssl?: { rejectUnauthorized: boolean; ca: string }
}

/** pg 模块最小形状 */
interface PgModuleLike {
    Client: new (config: PgConfigLike) => PgClientLike
}

const BASE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ROOT_DIR = resolveProjectRoot(BASE_ROOT)
const MODULES_DIR = join(ROOT_DIR, 'modules')

/** 读取站点配置 groups：仅接受字符串数组，结构不合规直接抛错 */
function readSiteGroups(moduleValue: unknown): readonly string[] {
    if (typeof moduleValue !== 'object' || moduleValue === null) {
        throw new Error('[db] cloudbaseone.config.ts 导出结构异常')
    }
    const config: unknown = Reflect.get(moduleValue, 'cloudbaseOneConfig')
    if (typeof config !== 'object' || config === null) {
        throw new Error('[db] 缺少 cloudbaseOneConfig 导出')
    }
    const groups: unknown = Reflect.get(config, 'groups')
    if (!Array.isArray(groups) || groups.some((group: unknown) => typeof group !== 'string')) {
        throw new Error('[db] cloudbaseOneConfig.groups 必须为字符串数组')
    }
    return groups as string[]
}

const siteConfigModule: unknown = await import(pathToFileURL(join(ROOT_DIR, 'cloudbaseone.config.ts')).href)
const CONFIG_GROUPS = readSiteGroups(siteConfigModule)

/** 判断值是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** 判断值是否为可用的 pg 模块 */
function isPgModule(value: unknown): value is PgModuleLike {
    if (typeof value !== 'object' || value === null) return false
    const clientCtor: unknown = Reflect.get(value, 'Client')
    return typeof clientCtor === 'function'
}

/** 加载 pg：复用 workspace 依赖 cloudsdkone 的驱动，避免在根目录重复声明 */
function loadPgModule(): PgModuleLike {
    const sdkPackage = join(ROOT_DIR, 'node_modules', 'cloudsdkone', 'package.json')
    const requireFromSdk = createRequire(sdkPackage)
    const moduleValue: unknown = requireFromSdk('pg')
    if (!isPgModule(moduleValue)) throw new Error('无法加载 pg 模块，请确认已执行 pnpm install')
    return moduleValue
}

/** 解析命令动作；非法或缺失时抛错并给出用法 */
export function parseAction(argv: readonly string[]): DbAction {
    const raw = argv[0]?.trim().toLowerCase() ?? ''
    if (raw === 'create' || raw === 'sync') return raw
    throw new Error('用法: pnpm db:create | pnpm db:sync（或 node scripts/db.ts create|sync）')
}

/** 列出目录下按文件名升序的 SQL 文件 */
export function listSqlFiles(dir: string): string[] {
    if (!existsSync(dir)) return []
    return readdirSync(dir)
        .filter((name) => name.endsWith('.sql'))
        .sort((left, right) => left.localeCompare(right))
}

/** 枚举底座与已启用套件下大模块级、小模块级的 SQL，按文件名全局升序排列 */
export function listModuleSqlFiles(subdir: 'migrations' | 'seeds'): Array<{ file: string; path: string }> {
    const dirs = [join(BASE_ROOT, 'packages', 'database', subdir)]
    if (existsSync(MODULES_DIR)) {
        for (const group of CONFIG_GROUPS) {
            const groupDir = join(MODULES_DIR, group)
            if (!existsSync(groupDir)) continue
            dirs.push(join(groupDir, 'database', subdir))
            readdirSync(groupDir, { withFileTypes: true })
                .filter((entry) => entry.isDirectory())
                .forEach((entry) => dirs.push(join(groupDir, entry.name, 'database', subdir)))
        }
    }
    const files = dirs
        .flatMap((dir) => listSqlFiles(dir).map((file) => ({ file, path: join(dir, file) })))
        .sort((left, right) => left.file.localeCompare(right.file))
    const byName = new Map<string, string>()
    for (const item of files) {
        const previous = byName.get(item.file)
        if (previous !== undefined) {
            throw new Error(`[db] ${subdir} 文件名冲突：${item.file}（${previous} 与 ${item.path}）`)
        }
        byName.set(item.file, item.path)
    }
    return files
}

/** 从查询结果读取行数据，非结果对象返回空数组 */
function readRows(result: unknown): ReadonlyArray<Record<string, unknown>> {
    if (!isRecord(result)) return []
    const rows: unknown = Reflect.get(result, 'rows')
    if (!Array.isArray(rows)) return []
    return rows.filter((row): row is Record<string, unknown> => isRecord(row))
}

/** 读取根 .env 到环境变量（已存在同名环境变量时以外部值为准） */
function loadRootEnv(): void {
    const envPath = join(ROOT_DIR, '.env')
    if (existsSync(envPath)) process.loadEnvFile(envPath)
}

/** 读取数据库连接配置：共享 PG 不支持 TCP 直连，缺 PG_DSN 时返回 null 由主流程跳过 */
function readPgConfig(): PgConfigLike | null {
    const dsn = process.env['PG_DSN']?.trim()
    if (dsn === undefined || dsn.length === 0) return null
    const ca = process.env['PG_SSL_CA']?.trim()
    if (ca === undefined || ca.length === 0) return { connectionString: dsn }
    return { connectionString: dsn, ssl: { rejectUnauthorized: true, ca } }
}

/** 在事务中执行一段 SQL；失败回滚并上抛 */
async function runInTransaction(client: PgClientLike, sql: string, label: string): Promise<void> {
    await client.query('BEGIN')
    try {
        await client.query(sql)
        await client.query('COMMIT')
    } catch (error) {
        await client.query('ROLLBACK')
        const message = error instanceof Error ? error.message : String(error)
        throw new Error(`${label} 执行失败: ${message}`, { cause: error })
    }
}

/** 确保迁移记录表存在 */
async function ensureMigrationTable(client: PgClientLike, schema: string): Promise<void> {
    const quoted = quotePgSchema(schema)
    await client.query(`
        CREATE SCHEMA IF NOT EXISTS ${quoted};
        CREATE TABLE IF NOT EXISTS ${quoted}.schema_migrations (
            version TEXT PRIMARY KEY,
            applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
    `)
}

/** 读取已应用的迁移版本集合 */
async function readAppliedVersions(client: PgClientLike, schema: string): Promise<Set<string>> {
    const quoted = quotePgSchema(schema)
    const result = await client.query(`SELECT version FROM ${quoted}.schema_migrations`)
    const versions = new Set<string>()
    for (const row of readRows(result)) {
        const version = row['version']
        if (typeof version === 'string' && version.length > 0) versions.add(version)
    }
    return versions
}

/** 执行尚未应用的迁移，返回应用与跳过的文件名列表 */
async function applyMigrations(
    client: PgClientLike,
    schema: string,
): Promise<{ applied: string[]; skipped: string[] }> {
    const quoted = quotePgSchema(schema)
    const files = listModuleSqlFiles('migrations')
    const appliedVersions = await readAppliedVersions(client, schema)
    const applied: string[] = []
    const skipped: string[] = []
    for (const file of files) {
        if (appliedVersions.has(file.file)) {
            skipped.push(file.file)
            continue
        }
        const sql = renderPgSql(readFileSync(file.path, 'utf8'), schema)
        await runInTransaction(client, sql, `迁移 ${file.file}`)
        await client.query(`INSERT INTO ${quoted}.schema_migrations (version) VALUES ($1)`, [file.file])
        applied.push(file.file)
    }
    return { applied, skipped }
}

/** 幂等执行全部种子文件，返回执行的文件名列表 */
async function applySeeds(client: PgClientLike, schema: string): Promise<string[]> {
    const files = listModuleSqlFiles('seeds')
    for (const file of files) {
        const sql = renderPgSql(readFileSync(file.path, 'utf8'), schema)
        await runInTransaction(client, sql, `种子 ${file.file}`)
    }
    return files.map((file) => file.file)
}

/** 主流程：连接 → 建迁移表 → 应用迁移 → 执行种子 */
async function main(): Promise<void> {
    loadRootEnv()
    const action = parseAction(process.argv.slice(2))
    const pgConfig = readPgConfig()
    if (pgConfig === null) {
        console.info(`[db] 未配置 PG_DSN，跳过 ${action}；请通过 CloudBase MCP 应用数据库迁移`)
        return
    }
    const schema = resolvePgSchema()
    const pgModule = loadPgModule()
    const client = new pgModule.Client(pgConfig)
    await client.connect()
    try {
        await ensureMigrationTable(client, schema)
        const migrationResult = await applyMigrations(client, schema)
        const seeds = await applySeeds(client, schema)
        console.log(
            `[db] ${action} 完成（schema=${schema}）：迁移应用 ${migrationResult.applied.length} 个` +
            `（${migrationResult.applied.join(', ') || '无'}），` +
            `跳过 ${migrationResult.skipped.length} 个；种子执行 ${seeds.length} 个（${seeds.join(', ') || '无'}）`,
        )
    } finally {
        await client.end()
    }
}

const entry = process.argv[1]
const isMain = entry !== undefined && resolve(entry) === fileURLToPath(import.meta.url)

if (isMain) {
    void main().catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        console.error(`[db] 执行失败: ${message}`)
        process.exitCode = 1
    })
}
