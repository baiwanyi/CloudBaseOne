/**
 * 用户目录的 PostgreSQL 接入：用 PgSdk 连接 cms 库并装配 UserDirectory。
 * 复用约定：PgSdk 模块级单例（云函数热实例复用连接池），资料查询复用管理面 getEndUserInfo。
 * 关键约束：生产需配置 PG_SSL_CA（PgSdk 强制 TLS）；缺少 PG_DSN 在配置读取阶段即抛错。
 */
import { PgSdk } from 'cloudbaseone/sdk/pg'
import { createEndUserProfileLookup } from './cloud-user-info'
import { createUserDirectory, type UserDirectory, type UserDirectoryQuery } from './user-directory'
import type { AuthFunctionConfig } from './config'
import type { PgConfig } from 'cloudbaseone/sdk/pg'

let sharedDirectory: UserDirectory | null = null

/** 构造 PG 连接配置：有 CA 时启用 TLS 并校验服务端证书 */
function buildPgConfig(config: AuthFunctionConfig): PgConfig {
    return {
        connectionString: config.pgDsn,
        ...(config.pgSslCa === null ? {} : { ssl: { rejectUnauthorized: true, ca: config.pgSslCa } }),
    }
}

/** 基于 PgSdk 构造查询抽象：与 PgSdk 的 queryOne/query 结构兼容 */
function createQueryAdapter(sdk: PgSdk): UserDirectoryQuery {
    return {
        queryOne: async (text, params): Promise<Record<string, unknown> | null> =>
            sdk.queryOne<Record<string, unknown>>(text, params),
        query: async (text, params): Promise<{ rows: ReadonlyArray<Record<string, unknown>> }> => {
            const result = await sdk.query<Record<string, unknown>>(text, params)
            return { rows: result.rows }
        },
    }
}

/** 获取共享的用户目录实例；首次调用时创建 PgSdk 单例并注入资料查询 */
export function getPgUserDirectory(config: AuthFunctionConfig): UserDirectory {
    if (sharedDirectory === null) {
        const sdk = PgSdk.create(buildPgConfig(config))
        sharedDirectory = createUserDirectory(createQueryAdapter(sdk), createEndUserProfileLookup())
    }
    return sharedDirectory
}
