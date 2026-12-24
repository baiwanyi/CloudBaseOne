/**
 * 图片基础处理参数构建：将公开 option 配置转换为 CloudBase 云存储 imageMogr2 URL 参数。
 * 复用约定：消费 @packages/contracts 的图片处理键名，供媒体库与图片选择器共用。
 * 关键约束：数值严格限定官方整数范围、枚举限定白名单，禁止把配置原文直接拼进 URL。
 */
const THUMBNAIL_MODES = ['off', 'scale', 'width', 'max', 'force'] as const
const CROP_MODES = ['off', 'cut', 'crop'] as const
const CROP_GRAVITIES = ['center', 'north', 'south', 'east', 'west', 'northwest', 'northeast', 'southwest', 'southeast'] as const
const IMAGE_FORMATS = ['src', 'jpg', 'png', 'webp', 'gif', 'bmp'] as const
const IMAGE_MOGR_PREFIX = 'imageMogr2/'

/** 图片处理配置值映射：兼容 fetchPublicOptions 的返回值 */
export type ImageProcessOptionValues = Readonly<Record<string, string | null | undefined>>

/** 解析严格十进制整数；空值、含符号、非整数或越界均返回 null */
function readInt(values: ImageProcessOptionValues, key: string, min: number, max: number): number | null {
    const raw = values[key]
    if (typeof raw !== 'string' || !/^\d+$/u.test(raw)) return null
    const value = Number(raw)
    if (!Number.isSafeInteger(value) || value < min || value > max) return null
    return value
}

/** 读取枚举配置，仅命中白名单时返回 */
function readEnum(values: ImageProcessOptionValues, key: string, allowed: readonly string[]): string | null {
    const raw = values[key]
    return typeof raw === 'string' && allowed.includes(raw) ? raw : null
}

/** 构造单值处理片段 */
function buildSimpleSegment(values: ImageProcessOptionValues, key: string, min: number, max: number, op: string): string | null {
    const value = readInt(values, key, min, max)
    return value === null ? null : `${op}/${value}`
}

/** 构造缩放片段：按百分比、指定宽度、限定最大宽高或强制宽高 */
function buildThumbnail(values: ImageProcessOptionValues): string | null {
    const mode = readEnum(values, 'image_thumbnail_mode', THUMBNAIL_MODES)
    if (mode === null || mode === 'off') return null
    if (mode === 'scale') {
        const scale = readInt(values, 'image_thumbnail_width', 1, 1000)
        return scale === null ? null : `thumbnail/!${scale}p`
    }
    const width = readInt(values, 'image_thumbnail_width', 1, 10000)
    if (width === null) return null
    if (mode === 'width') return `thumbnail/${width}x`
    const height = readInt(values, 'image_thumbnail_height', 1, 10000)
    if (height === null) return null
    return mode === 'max' ? `thumbnail/${width}x${height}` : `thumbnail/${width}x${height}!`
}

/** 构造裁剪片段：自定义偏移裁剪或带锚点的缩放裁剪 */
function buildCrop(values: ImageProcessOptionValues): string | null {
    const mode = readEnum(values, 'image_crop_mode', CROP_MODES)
    if (mode === null || mode === 'off') return null
    const width = readInt(values, 'image_crop_width', 1, 10000)
    const height = readInt(values, 'image_crop_height', 1, 10000)
    if (width === null || height === null) return null
    if (mode === 'cut') {
        const dx = readInt(values, 'image_crop_offset_x', 0, 9999) ?? 0
        const dy = readInt(values, 'image_crop_offset_y', 0, 9999) ?? 0
        return `cut/${width}x${height}x${dx}x${dy}`
    }
    const gravity = readEnum(values, 'image_crop_gravity', CROP_GRAVITIES)
    return gravity === null ? null : `crop/${width}x${height}/gravity/${gravity}`
}

/** 构造高斯模糊片段：半径与标准差须同时有效 */
function buildBlur(values: ImageProcessOptionValues): string | null {
    const radius = readInt(values, 'image_blur_radius', 1, 50)
    const sigma = readInt(values, 'image_blur_sigma', 1, 50)
    return radius === null || sigma === null ? null : `blur/${radius}x${sigma}`
}

/** 按固定顺序组装 imageMogr2 片段；全部默认关闭时返回空串 */
export function buildImageProcessParams(values: ImageProcessOptionValues): string {
    const format = readEnum(values, 'image_format', IMAGE_FORMATS)
    const segments = [
        buildThumbnail(values),
        buildCrop(values),
        buildSimpleSegment(values, 'image_rotate', 1, 360, 'rotate'),
        format !== null && format !== 'src' ? `format/${format}` : null,
        buildSimpleSegment(values, 'image_quality', 1, 100, 'quality'),
        buildBlur(values),
        buildSimpleSegment(values, 'image_sharpen', 10, 300, 'sharpen'),
    ].filter((segment): segment is string => segment !== null)
    return segments.length === 0 ? '' : `${IMAGE_MOGR_PREFIX}${segments.join('/')}`
}

/** 对图片访问 URL 追加处理参数；无参数或非图片时原样返回 */
export function applyImageProcess(url: string, params: string, mimeType?: string): string {
    if (params.length === 0 || url.length === 0) return url
    if (mimeType !== undefined && !mimeType.startsWith('image/')) return url
    const separator = url.includes('?') ? '&' : '?'
    return `${url}${separator}${params}`
}
