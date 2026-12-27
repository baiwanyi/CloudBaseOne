/**
 * 约定式注册聚合器测试：覆盖路径推导、启停过滤与冲突校验。
 * 复用约定：使用 Vitest 直接调用聚合器导出的纯函数，不依赖组件渲染。
 * 关键约束：异常用例必须抛出明确错误，确保扩展配置错误在启动期暴露。
 */
import { describe, expect, it } from 'vitest'
import { collectModuleOptionsFromDefinitions } from '../packages/register/module-options'
import { resolveModuleName, resolvePagePath } from '../packages/register/resolve-path'

describe('resolveModuleName', () => {
    it('从页面文件路径提取模块目录名', () => {
        expect(resolveModuleName('../modules/mall/merchant/pages/list/MerchantListPage.tsx')).toBe('merchant')
    })
})

describe('resolvePagePath', () => {
    it('模块入口页映射到模块路径', () => {
        expect(resolvePagePath('../modules/mall/merchant/pages/MerchantPage.tsx')).toBe('/merchant')
    })

    it('普通页面映射到模块下的子路径，与文件名无关', () => {
        expect(resolvePagePath('../modules/mall/merchant/pages/list/MerchantListPage.tsx')).toBe('/merchant/list')
    })

    it('方括号目录映射为动态参数段', () => {
        expect(resolvePagePath('../modules/mall/merchant/pages/[id]/MerchantDetailPage.tsx')).toBe('/merchant/:id')
    })

    it('多级动态段与静态段混合', () => {
        expect(resolvePagePath('../modules/mall/cms/pages/post/[slug]/edit/PostEditPage.tsx')).toBe(
            '/cms/post/:slug/edit',
        )
    })

    it('非 Page.tsx 结尾的文件抛出错误', () => {
        expect(() => resolvePagePath('../modules/mall/merchant/pages/index.tsx')).toThrow(
            '[register] 无法从文件路径推导页面路由',
        )
    })

    it('非约定路径抛出错误', () => {
        expect(() => resolvePagePath('../modules/mall/merchant/module.ts')).toThrow(
            '[register] 无法从文件路径推导页面路由',
        )
    })
})

describe('collectModuleOptionsFromDefinitions', () => {
    it('收集各模块 options 声明并保持顺序', () => {
        expect(
            collectModuleOptionsFromDefinitions([
                { name: 'merchant', options: [{ key: 'merchant_api_limit', value: '100', group: 'merchant' }] },
                { name: 'order', options: [{ key: 'order_ttl', value: '30', valueType: 'number' }] },
            ]),
        ).toEqual([
            { key: 'merchant_api_limit', value: '100', group: 'merchant' },
            { key: 'order_ttl', value: '30', valueType: 'number' },
        ])
    })

    it('配置键重复时抛出中文错误', () => {
        expect(() =>
            collectModuleOptionsFromDefinitions([
                { name: 'merchant', options: [{ key: 'shared_key', value: '1' }] },
                { name: 'order', options: [{ key: 'shared_key', value: '2' }] },
            ]),
        ).toThrow('[register] 模块配置键重复：shared_key')
    })
})
