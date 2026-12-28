/**
 * PostgreSQL schema 配置与渲染单元测试：覆盖默认值、格式校验与 SQL 替换。
 * 复用约定：直接调用 scripts/pg-schema 的纯函数，不连接数据库。
 * 关键约束：非法 schema 名必须显式抛错；治理表等不带 schema 前缀的标识符不得被误替换。
 */
import { describe, expect, it } from 'vitest'
import {
    DEFAULT_PG_SCHEMA,
    quotePgSchema,
    renderPgSql,
    resolveModulePgSchema,
    resolvePgSchema,
} from '../scripts/pg-schema'

describe('PG_SCHEMA 解析', () => {
    it('留空时使用默认值 cbos', () => {
        expect(resolvePgSchema({})).toBe(DEFAULT_PG_SCHEMA)
        expect(resolvePgSchema({ PG_SCHEMA: '   ' })).toBe('cbos')
    })

    it('接受 A-Za-z0-9 且最长 8 位', () => {
        expect(resolvePgSchema({ PG_SCHEMA: 'CbOs1234' })).toBe('CbOs1234')
        expect(resolvePgSchema({ PG_SCHEMA: ' cms ' })).toBe('cms')
    })

    it('拒绝非法字符、超长与空长度以外的值', () => {
        expect(() => resolvePgSchema({ PG_SCHEMA: 'cbos_1' })).toThrow('PG_SCHEMA')
        expect(() => resolvePgSchema({ PG_SCHEMA: 'a'.repeat(9) })).toThrow('PG_SCHEMA')
        expect(() => resolvePgSchema({ PG_SCHEMA: 'cbos;drop' })).toThrow('PG_SCHEMA')
        expect(() => quotePgSchema('a-b')).toThrow('PG_SCHEMA')
    })
})

describe('业务模块 schema 解析', () => {
    it('小模块 schema 优先于大模块 schema 与 PG_SCHEMA', () => {
        expect(
            resolveModulePgSchema(
                { moduleName: 'order', moduleSchema: 'ord', groupName: 'mall', groupSchema: 'mall' },
                { PG_SCHEMA: 'cbos' },
            ),
        ).toBe('ord')
    })

    it('小模块 schema 为空时依次回退大模块 schema、PG_SCHEMA 与默认值', () => {
        for (const moduleSchema of [undefined, null, '', '   ']) {
            expect(
                resolveModulePgSchema(
                    { moduleName: 'order', moduleSchema, groupName: 'mall', groupSchema: 'mall' },
                    { PG_SCHEMA: 'base' },
                ),
            ).toBe('mall')
            expect(
                resolveModulePgSchema(
                    { moduleName: 'order', moduleSchema, groupName: 'mall', groupSchema: '' },
                    { PG_SCHEMA: 'base' },
                ),
            ).toBe('base')
            expect(resolveModulePgSchema({ moduleName: 'order', moduleSchema }, {})).toBe(DEFAULT_PG_SCHEMA)
        }
        for (const groupSchema of [undefined, null, '', '   ']) {
            expect(resolveModulePgSchema({ groupName: 'mall', groupSchema }, { PG_SCHEMA: 'base' })).toBe('base')
        }
    })

    it('去除首尾空白并拒绝非法模块 schema', () => {
        expect(resolveModulePgSchema({ moduleSchema: ' ord ' }, {})).toBe('ord')
        expect(() => resolveModulePgSchema({ moduleName: 'order', moduleSchema: 'ord_1' }, {})).toThrow(
            '模块 order 的 schema 仅允许 A-Za-z0-9',
        )
        expect(() => resolveModulePgSchema({ groupName: 'mall', groupSchema: 'a'.repeat(9) }, {})).toThrow(
            '大模块 mall 的 schema 仅允许 A-Za-z0-9',
        )
    })

    it('基座与业务模块配置隔离：基座只读 PG_SCHEMA，业务模块优先使用自身声明', () => {
        expect(resolvePgSchema({ PG_SCHEMA: 'base' })).toBe('base')
        expect(resolveModulePgSchema({ moduleSchema: 'ord' }, { PG_SCHEMA: 'base' })).toBe('ord')
        expect(resolveModulePgSchema({}, { PG_SCHEMA: 'base' })).toBe('base')
    })
})

describe('SQL 渲染', () => {
    it('替换表限定名与 search_path 并引用标识符', () => {
        const sql =
            'CREATE SCHEMA IF NOT EXISTS cbos; CREATE TABLE cbos.posts (id int); SET search_path = pg_catalog, cbos;'
        expect(renderPgSql(sql, 'CbOs1234')).toBe(
            'CREATE SCHEMA IF NOT EXISTS "CbOs1234"; CREATE TABLE "CbOs1234".posts (id int); SET search_path = pg_catalog, "CbOs1234";',
        )
        expect(renderPgSql(sql, 'cbos')).toBe(
            'CREATE SCHEMA IF NOT EXISTS "cbos"; CREATE TABLE "cbos".posts (id int); SET search_path = pg_catalog, "cbos";',
        )
        expect(renderPgSql(sql, 'cms')).toBe(
            'CREATE SCHEMA IF NOT EXISTS "cms"; CREATE TABLE "cms".posts (id int); SET search_path = pg_catalog, "cms";',
        )
    })

    it('不误替换不带 schema 前缀的治理表', () => {
        expect(renderPgSql('CREATE TABLE cms_audit_log (id int);', 'cbos')).toBe('CREATE TABLE cms_audit_log (id int);')
    })
})
