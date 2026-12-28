/**
 * PostgreSQL schema 配置与 SQL 渲染：解析基座 schema 与业务模块 schema，并替换 SQL 中的默认前缀。
 * 复用约定：格式规则与默认值来自 @packages/shared-utils/pg-schema；基座 SQL 用 resolvePgSchema，
 * 业务模块 SQL 用 resolveModulePgSchema（小模块 schema > 大模块 schema > PG_SCHEMA > 默认 cbos）。
 * 关键约束：schema 名仅允许 A-Za-z0-9 且最长 8 位，解析后统一以双引号引用，防止标识符注入与大小写折叠。
 */
import {
    DEFAULT_PG_SCHEMA,
    PG_SCHEMA_PATTERN,
    normalizePgSchema,
} from '../packages/shared-utils/pg-schema.ts'

export { DEFAULT_PG_SCHEMA, PG_SCHEMA_PATTERN }

const SCHEMA_ERROR = 'PG_SCHEMA 仅允许 A-Za-z0-9，且长度不超过 8 位'

/** 业务模块 schema 声明：小模块与大模块均可提供，留空时逐级回退 */
export interface ModulePgSchemaOptions {
    readonly groupName?: string
    readonly groupSchema?: string | null
    readonly moduleName?: string
    readonly moduleSchema?: string | null
}

/** 读取基座模块 schema（PG_SCHEMA），留空时使用默认值 cbos */
export function resolvePgSchema(env: NodeJS.ProcessEnv = process.env): string {
    return normalizePgSchema(env['PG_SCHEMA'], 'PG_SCHEMA') ?? DEFAULT_PG_SCHEMA
}

/**
 * 解析业务模块 schema：小模块 schema > 大模块 schema > PG_SCHEMA > 默认 cbos。
 * 未声明、null、空串与纯空白均视为空并继续回退；非空非法值立即抛错。
 */
export function resolveModulePgSchema(
    options: ModulePgSchemaOptions = {},
    env: NodeJS.ProcessEnv = process.env,
): string {
    const moduleName = options.moduleName?.trim()
    const moduleLabel = moduleName ? `模块 ${moduleName} 的 schema` : '模块 schema'
    const moduleSchema = normalizePgSchema(options.moduleSchema, moduleLabel)
    if (moduleSchema !== null) return moduleSchema
    const groupName = options.groupName?.trim()
    const groupLabel = groupName ? `大模块 ${groupName} 的 schema` : '大模块 schema'
    const groupSchema = normalizePgSchema(options.groupSchema, groupLabel)
    if (groupSchema !== null) return groupSchema
    return resolvePgSchema(env)
}

/** 校验并输出可直接拼接进 DDL 的双引号 schema 标识符 */
export function quotePgSchema(schema: string): string {
    if (!PG_SCHEMA_PATTERN.test(schema)) throw new Error(SCHEMA_ERROR)
    return `"${schema}"`
}

/** 将 SQL 源文件里的默认 schema 前缀替换为指定 schema */
export function renderPgSql(sql: string, schema: string): string {
    const quoted = quotePgSchema(schema)
    return sql
        .replace(/CREATE SCHEMA IF NOT EXISTS cbos\b/g, `CREATE SCHEMA IF NOT EXISTS ${quoted}`)
        .replace(/pg_catalog,\s*cbos\b/g, `pg_catalog, ${quoted}`)
        .replace(/\bcbos\./g, `${quoted}.`)
}
