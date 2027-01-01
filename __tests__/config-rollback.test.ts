/**
 * 配置回滚 SQL 测试：校验历史动作约束、config_rollback 函数与授权，以及最终态 schema 定义。
 * 复用约定：读取 schema 文件做静态断言，不连接数据库。
 * 关键约束：回滚基于 old_value、写 rollback 历史并递增版本；无旧值返回 ROLLBACK_UNAVAILABLE。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('配置回滚 SQL', () => {
    it('配置域 schema 含历史表、回滚函数与允许 rollback 的约束', () => {
        const domain = read('packages/database/schema/0004_config.sql')
        const rpc = read('packages/database/schema/0004_config.sql')
        expect(domain).toContain('CREATE TABLE IF NOT EXISTS cbos.system_config_history')
        expect(domain).toContain(
            "CHECK (action IN ('create', 'update', 'toggle', 'delete', 'rollback'))",
        )
        expect(rpc).toContain('CREATE OR REPLACE FUNCTION public.config_rollback(')
        expect(rpc).toContain('GRANT EXECUTE ON FUNCTION public.config_rollback(bigint, bigint, text) TO service_role;')
    })

    it('config_rollback 基于 old_value 回滚并写 rollback 历史且仅授 service_role', () => {
        const sql = read('packages/database/schema/0004_config.sql')
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.config_rollback(')
        expect(sql).toContain('v_history.old_value')
        expect(sql).toContain("'ROLLBACK_UNAVAILABLE'")
        expect(sql).toContain("'rollback'")
        expect(sql).toContain('version = c.version + 1')
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.config_rollback(bigint, bigint, text) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.config_rollback(bigint, bigint, text) TO service_role;')
    })

    it('最终态 schema 已落实 rollback 历史约束更新与回滚函数授权', () => {
        const domain = read('packages/database/schema/0004_config.sql')
        const rpc = read('packages/database/schema/0004_config.sql')
        expect(domain).toContain('CONSTRAINT ck_system_config_history_action')
        expect(domain).toContain("CHECK (action IN ('create', 'update', 'toggle', 'delete', 'rollback'))")
        expect(rpc).toContain('CREATE OR REPLACE FUNCTION public.config_rollback(')
        expect(rpc).toContain('GRANT EXECUTE ON FUNCTION public.config_rollback(bigint, bigint, text) TO service_role;')
    })
})
