/**
 * 积分模块页面测试：校验模块声明、约定式页面元数据、菜单种子、服务端点与策略表单解析函数。
 * 复用约定：读取模块文件与 SQL 做静态断言，纯函数直接调用验证；不连接浏览器与数据库。
 * 关键约束：页面权限码为 credit:read 且分组为 credit；策略表单校验与服务端规则一致，非法输入不提交。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parsePolicyForm, toPolicyForm, type CreditPolicyFormData } from '../modules/mall/credit/pages/billing/hook/useCreditBilling'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const BASE_FORM: CreditPolicyFormData = {
    enabled: true,
    shortfallStrategy: 'STRICT',
    overdraftLimit: '0',
    alertThresholdsText: '80, 50, 20',
    priceMultipliersText: '{}',
}

describe('积分模块声明与页面', () => {
    it('模块声明分组 credit 且页面元数据受 credit:read 保护', () => {
        const moduleSource = read('modules/mall/credit/module.ts')
        expect(moduleSource).toContain("name: 'credit'")
        expect(moduleSource).toContain("group: { key: 'credit', title: '积分', order: 52 }")
        const meta = read('modules/mall/credit/pages/billing/CreditBilling.page.ts')
        expect(meta).toContain("group: 'credit'")
        expect(meta).toContain('CreditPermission.READ')
        expect(meta).toContain('isMenu: true')
    })

    it('菜单种子包含积分计费路径、credit:read 与已映射图标', () => {
        const seed = read('modules/mall/credit/database/seeds/0013_credit_menu_seed.sql')
        expect(seed).toContain("'/credit/billing'")
        expect(seed).toContain("'permission', 'credit:read'")
        expect(seed).toContain("'groupKey', 'credit'")
        expect(seed).toContain("'groupTitle', '积分'")
        expect(seed).toContain("'groupOrder', '52'")
        expect(seed).toContain("'icon', 'CreditCard'")
    })

    it('服务层覆盖五个管理端点路径并统一走 /credit 前缀', () => {
        const service = read('modules/mall/credit/services/credit.service.ts')
        expect(service).toContain("requestWithTenant<TData>('/credit'")
        for (const path of [
            '/admin/balance',
            '/admin/policy/get',
            '/admin/policy/upsert',
            '/admin/price-catalog/list',
            '/admin/packs/list',
        ]) {
            expect(service).toContain(`'${path}'`)
        }
    })

    it('页面以 credit:manage 判定写权限并通过 Hook 更新策略', () => {
        const page = read('modules/mall/credit/pages/billing/CreditBillingPage.tsx')
        expect(page).toContain('CreditPermission.MANAGE')
        expect(page).toContain('getPermissionKeys')
        expect(page).toContain('useCreditBilling')
        const hook = read('modules/mall/credit/pages/billing/hook/useCreditBilling.ts')
        expect(hook).toContain("['credit', 'balance']")
        expect(hook).toContain("['credit', 'policy']")
        expect(hook).toContain('creditService.updatePolicy')
    })
})

describe('积分策略表单解析', () => {
    it('服务端策略转为表单并保留阈值与倍率', () => {
        const form = toPolicyForm({
            enabled: false,
            shortfallStrategy: 'GRACE',
            overdraftLimit: 500,
            alertThresholds: [90, 60],
            priceMultipliers: { image_generate: 0.5 },
            updatedAt: '2026-12-26T00:00:00Z',
        })
        expect(form).toEqual({
            enabled: false,
            shortfallStrategy: 'GRACE',
            overdraftLimit: '500',
            alertThresholdsText: '90, 60',
            priceMultipliersText: JSON.stringify({ image_generate: 0.5 }, null, 2),
        })
    })

    it('合法表单解析为服务端入参，空阈值与空倍率文本按空值处理', () => {
        expect(parsePolicyForm(BASE_FORM)).toEqual({
            ok: true,
            value: {
                enabled: true,
                shortfallStrategy: 'STRICT',
                overdraftLimit: 0,
                alertThresholds: [80, 50, 20],
                priceMultipliers: {},
            },
        })
        const parsed = parsePolicyForm({
            enabled: false,
            shortfallStrategy: 'GRACE',
            overdraftLimit: '100000',
            alertThresholdsText: '',
            priceMultipliersText: '{"image_generate": 0.5, "order_create": 2}',
        })
        expect(parsed).toEqual({
            ok: true,
            value: {
                enabled: false,
                shortfallStrategy: 'GRACE',
                overdraftLimit: 100000,
                alertThresholds: [],
                priceMultipliers: { image_generate: 0.5, order_create: 2 },
            },
        })
        expect(parsePolicyForm({ ...BASE_FORM, priceMultipliersText: '' })).toMatchObject({
            ok: true,
            value: { priceMultipliers: {} },
        })
    })

    it('非法透支额度、阈值与倍率 JSON 均返回错误且不产出入参', () => {
        for (const overdraftLimit of ['', '-1', '1.5', 'abc', '1000000000']) {
            expect(parsePolicyForm({ ...BASE_FORM, overdraftLimit }).ok).toBe(false)
        }
        for (const alertThresholdsText of ['0', '101', 'abc', '1,2,3,4,5,6,7,8,9,10,11']) {
            expect(parsePolicyForm({ ...BASE_FORM, alertThresholdsText }).ok).toBe(false)
        }
        for (const priceMultipliersText of [
            'not-json',
            '[]',
            '{"Bad Key": 0.5}',
            '{"image_generate": 0.01}',
            '{"image_generate": "0.5"}',
        ]) {
            expect(parsePolicyForm({ ...BASE_FORM, priceMultipliersText }).ok).toBe(false)
        }
    })
})
