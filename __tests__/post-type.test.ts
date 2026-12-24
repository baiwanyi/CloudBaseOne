/**
 * 内容类型注册表单元测试：覆盖声明校验、保留键保护与注册表唯一性约束。
 * 复用约定：直接调用 packages/register 的纯函数，不依赖数据库与云函数运行时。
 * 关键约束：非法键、保留键与重复键必须显式抛错，不得静默降级或去重。
 */
import { describe, expect, it } from 'vitest'
import type { PostTypeDefinition } from '@packages/contracts'
import { buildPostTypeRegistry, definePostType } from '@packages/register/define-post-type'

const product: PostTypeDefinition = {
    key: 'product',
    labels: { singular: '产品', plural: '产品列表', menuName: '产品管理' },
    isPublic: true,
    showUi: true,
    supports: ['title', 'editor', 'excerpt'],
    taxonomies: ['category'],
    capabilities: { read: 'content:read', update: 'content:update' },
}

describe('内容类型声明', () => {
    it('合法定义原样返回', () => {
        expect(definePostType(product)).toEqual(product)
    })

    it('键格式不合法时抛错', () => {
        expect(() => definePostType({ ...product, key: 'Product' })).toThrow('内容类型键不合法')
        expect(() => definePostType({ ...product, key: '1product' })).toThrow('内容类型键不合法')
        expect(() => definePostType({ ...product, key: 'a'.repeat(65) })).toThrow('内容类型键不合法')
    })

    it('系统保留键不可自定义注册', () => {
        expect(() => definePostType({ ...product, key: 'menu' })).toThrow('系统保留类型不可自定义注册')
        expect(() => definePostType({ ...product, key: 'revision' })).toThrow('系统保留类型不可自定义注册')
    })

    it('展示名称为空时抛错', () => {
        expect(() => definePostType({ ...product, labels: { ...product.labels, singular: '  ' } })).toThrow(
            '展示名称不能为空',
        )
    })
})

describe('内容类型注册表', () => {
    it('默认包含四类内置类型', () => {
        const registry = buildPostTypeRegistry()
        expect([...registry.keys()]).toEqual(['post', 'page', 'menu', 'revision'])
    })

    it('合并自定义类型后可按 key 查询', () => {
        const registry = buildPostTypeRegistry([product])
        expect(registry.has('product')).toBe(true)
        expect(registry.get('product')?.labels.singular).toBe('产品')
    })

    it('与内置键或已注册键冲突时抛错', () => {
        expect(() => buildPostTypeRegistry([{ ...product, key: 'post' }])).toThrow('与内置类型冲突')
        expect(() => buildPostTypeRegistry([product, product])).toThrow('键重复')
    })
})
