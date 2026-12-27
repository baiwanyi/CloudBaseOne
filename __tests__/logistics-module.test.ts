/**
 * 物流模块页面注册测试：校验模块声明、三个约定式页面元数据与菜单种子一致。
 * 复用约定：读取模块文件与 SQL 做静态断言，不依赖浏览器与数据库。
 * 关键约束：页面权限码为 logistics:read 且分组为 logistics；菜单 slug 与页面路径一致。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('物流模块声明与页面', () => {
    it('模块声明分组 logistics 且三个页面元数据均归属该分组', () => {
        const moduleSource = read('modules/mall/logistics/module.ts')
        expect(moduleSource).toContain("name: 'logistics'")
        expect(moduleSource).toContain("group: { key: 'logistics', title: '物流', order: 47 }")
        for (const page of [
            'modules/mall/logistics/pages/accounts/Accounts.page.ts',
            'modules/mall/logistics/pages/deliveries/Deliveries.page.ts',
            'modules/mall/logistics/pages/print-records/PrintRecords.page.ts',
        ]) {
            const meta = read(page)
            expect(meta).toContain("group: 'logistics'")
            expect(meta).toContain('LogisticsPermission.READ')
            expect(meta).toContain('isMenu: true')
        }
    })

    it('菜单种子包含三个页面路径、logistics:read 与已映射图标', () => {
        const seed = read('modules/mall/logistics/database/seeds/0011_logistics_menu_seed.sql')
        for (const slug of ['/logistics/accounts', '/logistics/deliveries', '/logistics/print-records']) {
            expect(seed).toContain(`'${slug}'`)
        }
        expect(seed).toContain("'permission', 'logistics:read'")
        expect(seed).toContain("'groupKey', 'logistics'")
        expect(seed).toContain("'groupTitle', '物流'")
        for (const icon of ['ShieldCheck', 'Package', 'History']) {
            expect(seed).toContain(`'icon', '${icon}'`)
        }
    })

    it('服务层覆盖物流九个端点路径', () => {
        const service = read('modules/mall/logistics/services/logistics.service.ts')
        for (const path of [
            '/accounts/list',
            '/accounts/upsert',
            '/accounts/unbind',
            '/deliveries/list',
            '/deliveries/get',
            '/deliveries/create',
            '/deliveries/transition',
            '/print/records/list',
            '/print/records/create',
        ]) {
            expect(service).toContain(`'${path}'`)
        }
    })
})
