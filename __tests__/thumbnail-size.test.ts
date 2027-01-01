/**
 * 缩略图尺寸解析测试：覆盖 WxH 合法解析、越界与格式非法回退默认尺寸、按场景聚合解析。
 * 复用约定：直接调用纯函数 parseThumbnailSize 与 resolveThumbnailSizes，不挂载 React 与网络请求。
 * 关键约束：文章/页面默认 800x800，分类/标签默认 300x300；非法配置值不得透传为显示尺寸。
 */
import { describe, expect, it } from 'vitest'
import { DEFAULT_THUMBNAIL_SIZE_VALUES, THUMBNAIL_SIZE_KEYS, THUMBNAIL_SIZE_OPTION_KEYS } from '@packages/contracts'
import { parseThumbnailSize, resolveThumbnailSizes } from '../apps/src/utils/thumbnail-size'

describe('parseThumbnailSize', () => {
    it('解析合法的 WxH 文本并支持大小写与两端空白', () => {
        expect(parseThumbnailSize('800x800', THUMBNAIL_SIZE_KEYS.post)).toEqual({ width: 800, height: 800 })
        expect(parseThumbnailSize(' 640X480 ', THUMBNAIL_SIZE_KEYS.category)).toEqual({ width: 640, height: 480 })
    })

    it('缺失、格式非法或越界时回退对应场景默认尺寸', () => {
        expect(parseThumbnailSize(null, THUMBNAIL_SIZE_KEYS.post)).toEqual({
            width: 800,
            height: 800,
        })
        expect(parseThumbnailSize('abc', THUMBNAIL_SIZE_KEYS.category)).toEqual({
            width: 300,
            height: 300,
        })
        expect(parseThumbnailSize('800*800', THUMBNAIL_SIZE_KEYS.page)).toEqual({
            width: 800,
            height: 800,
        })
        expect(parseThumbnailSize('0x100', THUMBNAIL_SIZE_KEYS.tag)).toEqual(
            DEFAULT_THUMBNAIL_SIZE_VALUES.tag_thumbnail_size,
        )
        expect(parseThumbnailSize('10001x100', THUMBNAIL_SIZE_KEYS.post)).toEqual({
            width: 800,
            height: 800,
        })
        expect(parseThumbnailSize('800x', THUMBNAIL_SIZE_KEYS.post)).toEqual({ width: 800, height: 800 })
    })
})

describe('resolveThumbnailSizes', () => {
    it('按文章、页面、分类、标签场景解析并在缺失或非法时回退默认值', () => {
        expect(
            resolveThumbnailSizes({
                post_thumbnail_size: '1200x600',
                category_thumbnail_size: 'bad',
                tag_thumbnail_size: '200x200',
            }),
        ).toEqual({
            post: { width: 1200, height: 600 },
            page: { width: 800, height: 800 },
            category: { width: 300, height: 300 },
            tag: { width: 200, height: 200 },
        })
    })

    it('配置键清单与场景顺序保持一致', () => {
        expect(THUMBNAIL_SIZE_OPTION_KEYS).toEqual([
            'post_thumbnail_size',
            'page_thumbnail_size',
            'category_thumbnail_size',
            'tag_thumbnail_size',
        ])
    })
})
