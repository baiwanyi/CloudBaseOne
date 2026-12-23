/**
 * 数据库命令测试：覆盖动作解析与 SQL 文件枚举排序。
 * 复用约定：只测试纯函数与仓库内真实目录枚举，不连接数据库。
 * 关键约束：非法动作必须抛错；迁移与种子文件需按文件名升序返回。
 */
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { listSqlFiles, parseAction } from '../apps/scripts/db'

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')

describe('parseAction', () => {
    it('识别 create 与 sync', () => {
        expect(parseAction(['create'])).toBe('create')
        expect(parseAction(['SYNC'])).toBe('sync')
    })

    it('缺失或非法动作抛出用法提示', () => {
        expect(() => parseAction([])).toThrow(/用法/)
        expect(() => parseAction(['drop'])).toThrow(/用法/)
    })
})

describe('listSqlFiles', () => {
    it('按文件名升序返回迁移 SQL', () => {
        const files = listSqlFiles(resolve(ROOT, 'packages', 'database', 'migrations'))
        expect(files.length).toBeGreaterThan(0)
        expect(files[0]).toBe('0001_auth_domain.sql')
        expect([...files].sort((left, right) => left.localeCompare(right))).toEqual(files)
    })

    it('返回种子 SQL', () => {
        const files = listSqlFiles(resolve(ROOT, 'packages', 'database', 'seeds'))
        expect(files).toContain('0001_auth_seed.sql')
    })

    it('不存在的目录返回空数组', () => {
        expect(listSqlFiles(resolve(ROOT, 'packages', 'database', 'not-exists'))).toEqual([])
    })
})
