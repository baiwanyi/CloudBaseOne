/**
 * 配置回滚 SQL 测试：校验历史动作约束、config_rollback 函数与授权，以及 schema 与迁移同步。
 * 复用约定：读取 schema 与 migration 文件做静态断言，不连接数据库。
 * 关键约束：回滚基于 old_value、写 rollback 历史并递增版本；无旧值返回 ROLLBACK_UNAVAILABLE。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('配置回滚 SQL', () => {
    it('配置域 schema 与初始迁移逐字同步且历史约束允许 rollback', () => {
        expect(read('packages/database/schema/0012_config_domain.sql')).toBe(
            read('packages/database/migrations/0053_config_domain.sql'),
        )
        expect(read('packages/database/schema/0013_config_rpc.sql')).toBe(
            read('packages/database/migrations/0054_config_rpc.sql'),
        )
        expect(read('packages/database/schema/0012_config_domain.sql')).toContain(
            "CHECK (action IN ('create', 'update', 'toggle', 'delete', 'rollback'))",
        )
    })

    it('config_rollback 基于 old_value 回滚并写 rollback 历史且仅授 service_role', () => {
        const sql = read('packages/database/schema/0013_config_rpc.sql')
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.config_rollback(')
        expect(sql).toContain('v_history.old_value')
        expect(sql).toContain("'ROLLBACK_UNAVAILABLE'")
        expect(sql).toContain("'rollback'")
        expect(sql).toContain('version = c.version + 1')
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.config_rollback(bigint, bigint, text) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.config_rollback(bigint, bigint, text) TO service_role;')
    })

    it('0077 迁移更新约束并创建回滚函数', () => {
        const sql = read('packages/database/migrations/0077_config_rollback.sql')
        expect(sql).toContain('DROP CONSTRAINT IF EXISTS ck_system_config_history_action')
        expect(sql).toContain("CHECK (action IN ('create', 'update', 'toggle', 'delete', 'rollback'))")
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.config_rollback(')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.config_rollback(bigint, bigint, text) TO service_role;')
    })
})
