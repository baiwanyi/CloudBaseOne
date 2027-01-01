/**
 * 配置导入 SQL 测试：校验 0029 schema 的函数定义、批量校验与原子写入、历史记录与授权。
 * 复用约定：读取 schema 文件做静态断言，不连接数据库。
 * 关键约束：导入限定 1~100 条并对键名去重；先全量校验再写入，同名覆盖更新并记录历史。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')
const SCHEMA = 'packages/database/schema/0004_config.sql'

describe('配置导入 SQL', () => {
    it('schema 定义 config_import 函数与 service_role 授权', () => {
        const sql = read(SCHEMA)
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.config_import(')
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.config_import(bigint, jsonb, text) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.config_import(bigint, jsonb, text) TO service_role;')
    })

    it('config_import 校验批量入参、键名唯一与新增必填值', () => {
        const sql = read(SCHEMA)
        expect(sql).toContain('CREATE OR REPLACE FUNCTION public.config_import(p_tenant_id bigint, p_items jsonb, p_operator text)')
        expect(sql).toContain('jsonb_array_length(p_items) < 1 OR jsonb_array_length(p_items) > 100')
        expect(sql).toContain("v_key = ANY(v_seen)")
        expect(sql).toContain("'导入数据须为数组'")
        expect(sql).toContain("条新增配置缺少值")
        expect(sql).toContain("v_type NOT IN ('string', 'number', 'select', 'multi_select', 'text', 'secret')")
    })

    it('写入阶段覆盖更新并记录 create/update 历史，值未变统计为 unchanged', () => {
        const sql = read(SCHEMA)
        expect(sql).toContain('INSERT INTO cbos.system_config_history')
        expect(sql).toContain("'update', v_old.config_value, v_new.config_value")
        expect(sql).toContain("'create', NULL, v_new.config_value")
        expect(sql).toContain('v_unchanged := v_unchanged + 1')
        expect(sql).toContain("'created', v_created, 'updated', v_updated, 'unchanged', v_unchanged")
        expect(sql).toContain('v_old.is_encrypted')
    })

    it('函数撤销 PUBLIC 仅授 service_role', () => {
        const sql = read(SCHEMA)
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.config_import(bigint, jsonb, text) FROM PUBLIC;')
        expect(sql).toContain('GRANT EXECUTE ON FUNCTION public.config_import(bigint, jsonb, text) TO service_role;')
    })
})
