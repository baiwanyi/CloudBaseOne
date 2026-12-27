/**
 * 库存模块页面注册测试：校验模块声明、四个约定式页面元数据与菜单种子一致。
 * 复用约定：读取模块文件与 SQL 做静态断言，不依赖浏览器与数据库。
 * 关键约束：页面权限码为 stock:read 且分组为 inventory；菜单 slug 与页面路径一致。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('库存模块声明与页面', () => {
    it('模块声明分组 inventory 且四个页面元数据均归属该分组', () => {
        const moduleSource = read('modules/mall/inventory/module.ts')
        expect(moduleSource).toContain("name: 'inventory'")
        expect(moduleSource).toContain("group: { key: 'inventory', title: '库存', order: 27 }")
        for (const page of [
            'modules/mall/inventory/pages/stock/Stock.page.ts',
            'modules/mall/inventory/pages/logs/StockLogs.page.ts',
            'modules/mall/inventory/pages/alerts/StockAlerts.page.ts',
            'modules/mall/inventory/pages/recipes/Recipes.page.ts',
        ]) {
            const meta = read(page)
            expect(meta).toContain("group: 'inventory'")
            expect(meta).toContain('InventoryPermission.READ')
            expect(meta).toContain('isMenu: true')
        }
    })

    it('菜单种子包含四个页面路径、stock:read 权限与已映射图标', () => {
        const seed = read('modules/mall/inventory/database/seeds/0009_inventory_menu_seed.sql')
        for (const slug of ['/inventory/stock', '/inventory/logs', '/inventory/alerts', '/inventory/recipes']) {
            expect(seed).toContain(`'${slug}'`)
        }
        expect(seed).toContain("'permission', 'stock:read'")
        expect(seed).toContain("'groupKey', 'inventory'")
        expect(seed).toContain("'groupTitle', '库存'")
        for (const icon of ['Warehouse', 'History', 'FileCheck', 'Template']) {
            expect(seed).toContain(`'icon', '${icon}'`)
        }
    })

    it('服务层覆盖库存、配方、预估与预警端点路径', () => {
        const service = read('modules/mall/inventory/services/inventory.service.ts')
        for (const path of [
            '/stores/list',
            '/stock/list',
            '/stock/get',
            '/stock/inbound',
            '/stock/adjust',
            '/stock/logs',
            '/stock/alerts',
            '/stock/skus',
            '/stock/estimate',
            '/recipes/get',
            '/recipes/upsert',
            '/recipes/delete',
        ]) {
            expect(service).toContain(`'${path}'`)
        }
    })
})
