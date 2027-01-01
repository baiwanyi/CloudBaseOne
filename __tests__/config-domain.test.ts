/**
 * 系统配置域底座测试：校验 config 域 schema 表结构、RLS 与 RPC 授权清单。
 * 复用约定：直接读取 packages/database 下的 schema SQL 文件做静态断言，不连接数据库。
 * 关键约束：配置表启用 ENABLE + FORCE RLS 且策略使用 app.current_tenant；写 RPC 撤销 PUBLIC 并仅授 service_role。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const DOMAIN_SCHEMA = 'packages/database/schema/0004_config.sql'
const RPC_SCHEMA = 'packages/database/schema/0004_config.sql'

const RPC_SIGNATURES = [
    'config_list(bigint, text, text)',
    'config_get(bigint, text)',
    'config_create(bigint, text, jsonb, text)',
    'config_update(bigint, text, integer, jsonb, text)',
    'config_toggle(bigint, text, integer, text)',
    'config_delete(bigint, text, integer, text)',
    'config_public_values(bigint, text[])',
    'config_history_list(bigint, text, integer, integer)',
]

describe('系统配置域 SQL', () => {
    it('schema 定义配置域表与 RPC 清单', () => {
        const domain = read(DOMAIN_SCHEMA)
        const rpc = read(RPC_SCHEMA)
        expect(domain).toContain('CREATE TABLE IF NOT EXISTS cbos.system_config')
        expect(rpc).toContain('CREATE OR REPLACE FUNCTION public.config_list(')
        expect(rpc).toContain('CREATE OR REPLACE FUNCTION public.config_rollback(')
    })

    it('配置表启用 FORCE RLS 且策略使用 app.current_tenant', () => {
        const domain = read(DOMAIN_SCHEMA)
        expect(domain).toContain('CREATE TABLE IF NOT EXISTS cbos.system_config')
        expect(domain).toContain('CREATE TABLE IF NOT EXISTS cbos.system_config_history')
        expect(domain).toContain('ENABLE ROW LEVEL SECURITY')
        expect(domain).toContain('FORCE ROW LEVEL SECURITY')
        expect(domain).toContain("current_setting(''app.current_tenant'', true)::bigint")
        expect(domain).toContain("UNIQUE (tenant_id, config_key)")
        expect(domain).toContain("value_type IN ('string', 'number', 'select', 'multi_select', 'text', 'secret')")
        expect(domain).toContain("action IN ('create', 'update', 'toggle', 'delete', 'rollback')")
    })

    it('RPC 全部撤销 PUBLIC、仅授 service_role，且包含版本冲突与系统保护分支', () => {
        const rpc = read(RPC_SCHEMA)
        for (const signature of RPC_SIGNATURES) {
            expect(rpc).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(rpc).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
        expect(rpc).toContain("'VERSION_CONFLICT'")
        expect(rpc).toContain("'SYSTEM_PROTECTED'")
        expect(rpc).toContain('FOR UPDATE')
        expect(rpc).toContain('c.is_encrypted = FALSE')
    })
})
