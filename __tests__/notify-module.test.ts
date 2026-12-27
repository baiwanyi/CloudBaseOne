/**
 * 通知模块页面注册测试：校验模块声明、两个约定式页面元数据与菜单种子一致。
 * 复用约定：读取模块文件与 SQL 做静态断言，不依赖浏览器与数据库。
 * 关键约束：页面权限码为 notify:read 且分组为 notify；菜单 slug 与页面路径一致。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('通知模块声明与页面', () => {
    it('模块声明分组 notify 且两个页面元数据均归属该分组', () => {
        const moduleSource = read('modules/mall/notify/module.ts')
        expect(moduleSource).toContain("name: 'notify'")
        expect(moduleSource).toContain("group: { key: 'notify', title: '通知', order: 60 }")
        for (const page of [
            'modules/mall/notify/pages/templates/Templates.page.ts',
            'modules/mall/notify/pages/records/Records.page.ts',
        ]) {
            const meta = read(page)
            expect(meta).toContain("group: 'notify'")
            expect(meta).toContain('NotifyPermission.READ')
            expect(meta).toContain('isMenu: true')
        }
    })

    it('菜单种子包含两个页面路径、notify:read 与已映射图标', () => {
        const seed = read('modules/mall/notify/database/seeds/0010_notify_menu_seed.sql')
        for (const slug of ['/notify/templates', '/notify/records']) {
            expect(seed).toContain(`'${slug}'`)
        }
        expect(seed).toContain("'permission', 'notify:read'")
        expect(seed).toContain("'groupKey', 'notify'")
        expect(seed).toContain("'groupTitle', '通知'")
        for (const icon of ['FileText', 'FileCheck']) {
            expect(seed).toContain(`'icon', '${icon}'`)
        }
    })

    it('服务层覆盖通知五个端点路径', () => {
        const service = read('modules/mall/notify/services/notify.service.ts')
        for (const path of [
            '/notify/templates/list',
            '/notify/templates/upsert',
            '/notify/records/list',
            '/notify/records/retry',
            '/notify/records/dispatch',
        ]) {
            expect(service).toContain(`'${path}'`)
        }
    })
})
