/**
 * 约定式注册聚合器测试：覆盖路径推导、启停过滤与冲突校验。
 * 复用约定：使用 Vitest 直接调用聚合器导出的纯函数，不依赖组件渲染。
 * 关键约束：异常用例必须抛出明确错误，确保扩展配置错误在启动期暴露。
 */
import { describe, expect, it } from 'vitest'
import { resolveModuleName, resolvePagePath } from '../packages/register/resolve-path'

describe('resolveModuleName', () => {
    it('从页面文件路径提取模块目录名', () => {
        expect(resolveModuleName('../../extensions/modules/merchant/pages/list/index.tsx')).toBe(
            'merchant',
        )
    })
})

describe('resolvePagePath', () => {
    it('模块入口页映射到模块路径', () => {
        expect(resolvePagePath('../../extensions/modules/merchant/pages/index.tsx')).toBe(
            '/merchant',
        )
    })

    it('普通页面映射到模块下的子路径', () => {
        expect(resolvePagePath('../../extensions/modules/merchant/pages/list/index.tsx')).toBe(
            '/merchant/list',
        )
    })

    it('方括号目录映射为动态参数段', () => {
        expect(
            resolvePagePath('../../extensions/modules/merchant/pages/[id]/index.tsx'),
        ).toBe('/merchant/:id')
    })

    it('多级动态段与静态段混合', () => {
        expect(
            resolvePagePath('../../extensions/modules/cms/pages/post/[slug]/edit/index.tsx'),
        ).toBe('/cms/post/:slug/edit')
    })

    it('非约定路径抛出错误', () => {
        expect(() => resolvePagePath('../../extensions/modules/merchant/module.ts')).toThrow(
            '[register] 无法从文件路径推导页面路由',
        )
    })
})
