/**
 * PostgreSQL schema 配置与 SQL 渲染：从 PG_SCHEMA 解析业务 schema 名并替换 SQL 中的默认前缀。
 * 复用约定：apps/scripts/db.ts 与数据库执行入口共用本模块；SQL 源文件以默认名 cbos 落盘。
 * 关键约束：schema 名仅允许 A-Za-z0-9 且最长 8 位，解析后统一以双引号引用，防止标识符注入与大小写折叠。
 */

export const DEFAULT_PG_SCHEMA = 'cbos'
export const PG_SCHEMA_PATTERN = /^[A-Za-z0-9]{1,8}$/
const SCHEMA_ERROR = 'PG_SCHEMA 仅允许 A-Za-z0-9，且长度不超过 8 位'

/** 读取 PG_SCHEMA，留空时使用默认值 cbos */
export function resolvePgSchema(env: NodeJS.ProcessEnv = process.env): string {
    const raw = (env['PG_SCHEMA'] ?? '').trim()
    if (raw === '') return DEFAULT_PG_SCHEMA
    if (!PG_SCHEMA_PATTERN.test(raw)) throw new Error(SCHEMA_ERROR)
    return raw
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
