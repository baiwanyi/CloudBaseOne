/**
 * 图片基础处理参数构建测试：覆盖七类 imageMogr2 操作、组合顺序、URL 拼接与注入防护。
 * 复用约定：直接测 @apps/utils 导出的纯函数，不加载 React 组件与网络请求。
 * 关键约束：非法或越界配置不得拼入 URL；非图片不得追加处理参数。
 */
import { describe, expect, it } from 'vitest'
import { applyImageProcess, buildImageProcessParams } from '../apps/src/utils/image-process'

const SIGNED_URL = 'https://example.cos.ap-shanghai.myqcloud.com/default/202612/a.png?sign=abc&t=123'

describe('buildImageProcessParams', () => {
    it('默认配置全部关闭时返回空串', () => {
        expect(buildImageProcessParams({})).toBe('')
        expect(
            buildImageProcessParams({
                image_thumbnail_mode: 'off',
                image_crop_mode: 'off',
                image_rotate: '0',
                image_format: 'src',
                image_quality: '0',
                image_blur_radius: '0',
                image_blur_sigma: '0',
                image_sharpen: '0',
            }),
        ).toBe('')
    })

    it('缩放支持百分比、指定宽度、限定最大宽高与强制宽高', () => {
        expect(buildImageProcessParams({ image_thumbnail_mode: 'scale', image_thumbnail_width: '50' })).toBe(
            'imageMogr2/thumbnail/!50p',
        )
        expect(buildImageProcessParams({ image_thumbnail_mode: 'width', image_thumbnail_width: '640' })).toBe(
            'imageMogr2/thumbnail/640x',
        )
        expect(
            buildImageProcessParams({
                image_thumbnail_mode: 'max',
                image_thumbnail_width: '640',
                image_thumbnail_height: '480',
            }),
        ).toBe('imageMogr2/thumbnail/640x480')
        expect(
            buildImageProcessParams({
                image_thumbnail_mode: 'force',
                image_thumbnail_width: '640',
                image_thumbnail_height: '480',
            }),
        ).toBe('imageMogr2/thumbnail/640x480!')
    })

    it('裁剪支持自定义偏移与带锚点的缩放裁剪', () => {
        expect(
            buildImageProcessParams({
                image_crop_mode: 'cut',
                image_crop_width: '600',
                image_crop_height: '600',
                image_crop_offset_x: '100',
                image_crop_offset_y: '10',
            }),
        ).toBe('imageMogr2/cut/600x600x100x10')
        expect(
            buildImageProcessParams({
                image_crop_mode: 'crop',
                image_crop_width: '300',
                image_crop_height: '400',
                image_crop_gravity: 'center',
            }),
        ).toBe('imageMogr2/crop/300x400/gravity/center')
    })

    it('旋转、格式转换、质量、高斯模糊与锐化按官方范围生效', () => {
        expect(
            buildImageProcessParams({
                image_rotate: '90',
                image_format: 'webp',
                image_quality: '85',
                image_blur_radius: '8',
                image_blur_sigma: '5',
                image_sharpen: '70',
            }),
        ).toBe('imageMogr2/rotate/90/format/webp/quality/85/blur/8x5/sharpen/70')
    })

    it('组合操作按缩放、裁剪、旋转、格式、质量、模糊、锐化固定顺序生成', () => {
        expect(
            buildImageProcessParams({
                image_thumbnail_mode: 'scale',
                image_thumbnail_width: '50',
                image_format: 'webp',
                image_quality: '80',
            }),
        ).toBe('imageMogr2/thumbnail/!50p/format/webp/quality/80')
    })

    it('缺少必要参数或越界配置时忽略对应操作', () => {
        expect(buildImageProcessParams({ image_thumbnail_mode: 'max', image_thumbnail_width: '640' })).toBe('')
        expect(buildImageProcessParams({ image_thumbnail_mode: 'scale', image_thumbnail_width: '1001' })).toBe('')
        expect(
            buildImageProcessParams({
                image_crop_mode: 'crop',
                image_crop_width: '300',
                image_crop_height: '300',
                image_crop_gravity: 'face',
            }),
        ).toBe('')
        expect(buildImageProcessParams({ image_rotate: '361' })).toBe('')
        expect(buildImageProcessParams({ image_format: 'avif' })).toBe('')
        expect(buildImageProcessParams({ image_quality: '101' })).toBe('')
        expect(buildImageProcessParams({ image_blur_radius: '51', image_blur_sigma: '5' })).toBe('')
        expect(buildImageProcessParams({ image_blur_radius: '8' })).toBe('')
        expect(buildImageProcessParams({ image_sharpen: '9' })).toBe('')
    })

    it('拒绝含注入字符与非整数字符串的配置值', () => {
        expect(buildImageProcessParams({ image_rotate: '90|watermark/2/text/abc' })).toBe('')
        expect(buildImageProcessParams({ image_quality: '80/format/webp' })).toBe('')
        expect(buildImageProcessParams({ image_thumbnail_width: '-50' })).toBe('')
        expect(buildImageProcessParams({ image_thumbnail_width: '50.5' })).toBe('')
        expect(buildImageProcessParams({ image_format: 'webp|saveas/abc' })).toBe('')
    })
})

describe('applyImageProcess', () => {
    const params = 'imageMogr2/thumbnail/!50p/format/webp/quality/80'

    it('无 query 时用 ? 追加处理参数', () => {
        expect(applyImageProcess('https://example.com/a.png', params, 'image/png')).toBe(
            'https://example.com/a.png?imageMogr2/thumbnail/!50p/format/webp/quality/80',
        )
    })

    it('已有签名 query 时用 & 追加处理参数', () => {
        expect(applyImageProcess(SIGNED_URL, params, 'image/png')).toBe(
            `${SIGNED_URL}&imageMogr2/thumbnail/!50p/format/webp/quality/80`,
        )
    })

    it('非图片或无处理参数时原样返回', () => {
        expect(applyImageProcess(SIGNED_URL, params, 'application/pdf')).toBe(SIGNED_URL)
        expect(applyImageProcess(SIGNED_URL, '', 'image/png')).toBe(SIGNED_URL)
        expect(applyImageProcess('', params, 'image/png')).toBe('')
    })
})
