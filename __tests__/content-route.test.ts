/**
 * 内容路由解析测试：覆盖分类法判定、内容类型路径映射与编辑页地址拼装。
 * 复用约定：直接调用纯函数，不挂载 React 与路由运行时。
 * 关键约束：尾部斜杠必须被规范化；未知内置路径回退 post；编辑页 publicId 必须被 URL 编码。
 */
import { describe, expect, it } from 'vitest'
import { resolveContentPostType, resolveTermTaxonomy } from '../apps/src/pages/Content/utils/route'
import { buildPostEditorPath } from '../apps/src/utils/content-path'

describe('resolveTermTaxonomy', () => {
    it('按路径区分标签与分类，并兼容尾部斜杠', () => {
        expect(resolveTermTaxonomy('/tags')).toBe('tag')
        expect(resolveTermTaxonomy('/tags/')).toBe('tag')
        expect(resolveTermTaxonomy('/categories')).toBe('category')
        expect(resolveTermTaxonomy('/categories/')).toBe('category')
    })
})

describe('resolveContentPostType', () => {
    it('路由参数优先于路径映射', () => {
        expect(resolveContentPostType('/type/custom_type', 'custom_type')).toBe('custom_type')
        expect(resolveContentPostType('/posts', 'page')).toBe('page')
    })

    it('内置类型路径映射并兼容尾部斜杠', () => {
        expect(resolveContentPostType('/posts', undefined)).toBe('post')
        expect(resolveContentPostType('/pages', undefined)).toBe('page')
        expect(resolveContentPostType('/pages/', undefined)).toBe('page')
    })

    it('空参数与未知路径回退 post', () => {
        expect(resolveContentPostType('/unknown', undefined)).toBe('post')
        expect(resolveContentPostType('/pages', '')).toBe('page')
        expect(resolveContentPostType('/', undefined)).toBe('post')
    })
})

describe('buildPostEditorPath', () => {
    it('拼装编辑页地址并编码 publicId', () => {
        expect(buildPostEditorPath('create', 'post')).toBe('/post/create?postType=post')
        expect(buildPostEditorPath('a b/c', 'custom_type')).toBe('/post/a%20b%2Fc?postType=custom_type')
    })
})
