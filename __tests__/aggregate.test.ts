/**
 * 约定式注册聚合器测试：覆盖路径推导、启停过滤与冲突校验。
 * 复用约定：使用 Vitest 直接调用聚合器导出的纯函数，不依赖组件渲染。
 * 关键约束：异常用例必须抛出明确错误，确保扩展配置错误在启动期暴露。
 */
import { describe, expect, it } from 'vitest'
import { collectModuleFileModules, flattenModuleGroups } from '../packages/register/aggregate'
import { defineGroupModule, defineModule } from '../packages/register/define-module'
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

describe('flattenModuleGroups', () => {
    it('按套件与启用小模块过滤，并保留小模块声明内容', () => {
        const groups = [
            {
                dir: 'mall',
                definition: {
                    name: 'mall',
                    modules: [
                        { name: 'order', group: { key: 'order', title: '订单', order: 45 } },
                        {
                            name: 'product',
                            group: { key: 'product', title: '商品', order: 25 },
                            options: [{ key: 'p', value: '1' }],
                        },
                    ],
                },
            },
            { dir: 'display', definition: { name: 'display', modules: [{ name: 'ws', anonymousRoutes: [] }] } },
        ]
        expect(flattenModuleGroups(groups, undefined, ['mall']).map((item) => item.name)).toEqual(['order', 'product'])
        expect(flattenModuleGroups(groups, ['product'], ['mall']).map((item) => item.name)).toEqual(['product'])
        expect(flattenModuleGroups(groups, undefined, ['display']).map((item) => item.name)).toEqual(['ws'])
    })

    it('大模块名称与目录不一致时抛出错误', () => {
        expect(() =>
            flattenModuleGroups([{ dir: 'mall', definition: { name: 'other', modules: [{ name: 'order' }] } }]),
        ).toThrow('[register] 大模块声明名称与目录不一致')
    })

    it('跨大模块出现重复小模块名时抛出错误', () => {
        expect(() =>
            flattenModuleGroups([
                { dir: 'mall', definition: { name: 'mall', modules: [{ name: 'order' }] } },
                { dir: 'display', definition: { name: 'display', modules: [{ name: 'order' }] } },
            ]),
        ).toThrow('[register] 模块名称重复：order')
    })
})

describe('defineGroupModule', () => {
    it('拒绝空大模块名、空小模块清单与重复小模块名', () => {
        expect(() => defineGroupModule({ name: '', modules: [{ name: 'order' }] })).toThrow(
            '[register] 大模块名称不能为空',
        )
        expect(() => defineGroupModule({ name: 'mall', modules: [] })).toThrow(
            '[register] 大模块至少需要声明一个小模块',
        )
        expect(() => defineGroupModule({ name: 'mall', modules: [{ name: 'order' }, { name: 'order' }] })).toThrow(
            '[register] 模块名称重复：order',
        )
    })
})

describe('模块 schema 声明', () => {
    it('defineModule 接受合法 schema 与空值占位并拒绝非法 schema', () => {
        expect(defineModule({ name: 'mall', schema: 'mall' }).schema).toBe('mall')
        expect(defineModule({ name: 'mall', schema: '   ' }).schema).toBe('   ')
        expect(defineModule({ name: 'mall', schema: null }).schema).toBeNull()
        expect(() => defineModule({ name: 'mall', schema: 'mall_1' })).toThrow(
            '[register] 模块 mall 的 schema 仅允许 A-Za-z0-9，且长度不超过 8 位',
        )
    })

    it('defineGroupModule 校验大模块与小模块 schema', () => {
        const group = defineGroupModule({
            name: 'mall',
            schema: 'mall',
            modules: [{ name: 'order', schema: 'ord' }, { name: 'product', schema: null }, { name: 'credit' }],
        })
        expect(group.schema).toBe('mall')
        expect(group.modules[0]?.schema).toBe('ord')
        expect(group.modules[1]?.schema).toBeNull()
        expect(defineGroupModule({ name: 'mall', schema: null, modules: [{ name: 'order' }] }).schema).toBeNull()
        expect(() => defineGroupModule({ name: 'mall', schema: 'a'.repeat(9), modules: [{ name: 'order' }] })).toThrow(
            '[register] 大模块 mall 的 schema 仅允许 A-Za-z0-9',
        )
        expect(() => defineGroupModule({ name: 'mall', modules: [{ name: 'order', schema: 'order_1' }] })).toThrow(
            '[register] 模块 order 的 schema 仅允许 A-Za-z0-9',
        )
    })
})

describe('模块文件归属目录声明', () => {
    it('defineModule 校验文件归属模块键、标签与模块内唯一性', () => {
        expect(() => defineModule({ name: 'mall', fileModules: [{ key: 'Product', label: '商品' }] })).toThrow(
            '[register] 文件归属模块键不合法：Product',
        )
        expect(() => defineModule({ name: 'mall', fileModules: [{ key: 'product', label: '' }] })).toThrow(
            '[register] 文件归属模块标签不合法：product',
        )
        expect(() =>
            defineModule({
                name: 'mall',
                fileModules: [
                    { key: 'product', label: '商品' },
                    { key: 'product', label: '商品图' },
                ],
            }),
        ).toThrow('[register] 文件归属模块重复：product')
    })

    it('collectModuleFileModules 收集业务模块声明并拒绝与基座内置模块冲突', () => {
        expect(
            collectModuleFileModules([
                { name: 'mall', fileModules: [{ key: 'product', label: '商品', order: 2 }] },
                { name: 'user', fileModules: [{ key: 'avatar', label: '头像', order: 1 }] },
            ]),
        ).toEqual([
            { key: 'product', label: '商品', order: 2 },
            { key: 'avatar', label: '头像', order: 1 },
        ])
        expect(() =>
            collectModuleFileModules([{ name: 'mall', fileModules: [{ key: 'attachment', label: '业务附件' }] }]),
        ).toThrow('[register] 文件归属模块重复：attachment')
        expect(() =>
            collectModuleFileModules([
                { name: 'mall', fileModules: [{ key: 'product', label: '商品' }] },
                { name: 'mall_extra', fileModules: [{ key: 'product', label: '商品图' }] },
            ]),
        ).toThrow('[register] 文件归属模块重复：product')
    })
})
