/**
 * 媒体上传 options 解析测试：覆盖 10MB 默认上限、5 类图片白名单、收窄规则与非法参数拒绝。
 * 复用约定：直接测 useMediaUpload 导出的纯函数，不加载 React 组件与网络请求。
 * 关键约束：options 不得放宽 10MB 上限或 5 类图片白名单。
 */
import { describe, expect, it } from 'vitest'
import { resolveMediaUploadOptions } from '../apps/src/hooks/useMediaUpload'

const DEFAULT_MAX_BYTES = 10 * 1024 * 1024

function createFile(name: string, type: string, size = 1024): File {
    const file = new File(['x'], name, { type })
    Object.defineProperty(file, 'size', { value: size })
    return file
}

describe('resolveMediaUploadOptions', () => {
    it('不传 options 时沿用默认类型白名单与消毒标题', () => {
        const result = resolveMediaUploadOptions(createFile('示例.png', 'image/png'))
        expect(result.mimeType).toBe('image/png')
        expect(result.title).toBe('示例.png')
        expect(result.upsert).toBe(false)
    })

    it('10MB 以内文件通过，超过 10MB 被拒绝', () => {
        expect(() => resolveMediaUploadOptions(createFile('a.png', 'image/png', DEFAULT_MAX_BYTES))).not.toThrow()
        expect(() => resolveMediaUploadOptions(createFile('a.png', 'image/png', DEFAULT_MAX_BYTES + 1))).toThrow(
            '单个文件不能超过 10 MB',
        )
    })

    it('maxSizeBytes 可收窄上限，超过默认上限时钳制为 10MB', () => {
        expect(() => resolveMediaUploadOptions(createFile('a.png', 'image/png', 2048), { maxSizeBytes: 1024 })).toThrow(
            '单个文件不能超过 1 KB',
        )
        expect(() =>
            resolveMediaUploadOptions(createFile('a.png', 'image/png', DEFAULT_MAX_BYTES + 1), {
                maxSizeBytes: 100 * 1024 * 1024,
            }),
        ).toThrow('单个文件不能超过 10 MB')
    })

    it('maxSizeBytes 非正数或非有限数值时拒绝', () => {
        expect(() => resolveMediaUploadOptions(createFile('a.png', 'image/png'), { maxSizeBytes: 0 })).toThrow(
            '上传大小上限必须为正数',
        )
        expect(() => resolveMediaUploadOptions(createFile('a.png', 'image/png'), { maxSizeBytes: Number.NaN })).toThrow(
            '上传大小上限必须为正数',
        )
    })

    it('仅允许 5 类图片且 allowedMimeTypes 不得放宽白名单', () => {
        expect(() => resolveMediaUploadOptions(createFile('a.svg', 'image/svg+xml'))).toThrow('不支持的文件类型')
        expect(() => resolveMediaUploadOptions(createFile('a.bin', ''))).toThrow('不支持的文件类型')
        expect(() =>
            resolveMediaUploadOptions(createFile('a.png', 'image/png'), { allowedMimeTypes: ['image/svg+xml'] }),
        ).toThrow('图片类型白名单不得放宽')
    })

    it('allowedMimeTypes 收窄生效，contentType 覆盖须命中白名单', () => {
        expect(
            resolveMediaUploadOptions(createFile('a.png', 'image/png'), {
                allowedMimeTypes: ['image/png'],
            }).mimeType,
        ).toBe('image/png')
        expect(() =>
            resolveMediaUploadOptions(createFile('a.gif', 'image/gif'), {
                allowedMimeTypes: ['image/png'],
            }),
        ).toThrow('不支持的文件类型')
        expect(
            resolveMediaUploadOptions(createFile('a.jpg', 'image/jpeg'), { contentType: 'image/png' }).mimeType,
        ).toBe('image/png')
    })

    it('title 覆盖并消毒文件名，空或超过 200 字符时拒绝', () => {
        expect(resolveMediaUploadOptions(createFile('a/..png', 'image/png'), { title: '自定义标题' }).title).toBe(
            '自定义标题',
        )
        expect(resolveMediaUploadOptions(createFile('a<b>.png', 'image/png')).title).toBe('a_b_.png')
        expect(() => resolveMediaUploadOptions(createFile('a.png', 'image/png'), { title: '' })).toThrow(
            '文件标题长度须为 1~200 个字符',
        )
        expect(
            resolveMediaUploadOptions(createFile('a.png', 'image/png'), { title: '图'.repeat(201) }).title,
        ).toHaveLength(200)
    })

    it('upsert 按配置透传', () => {
        expect(resolveMediaUploadOptions(createFile('a.png', 'image/png'), { upsert: true }).upsert).toBe(true)
    })
})
