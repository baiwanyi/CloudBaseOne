/**
 * 缩略图尺寸解析工具：把 options 中的 WxH 文本解析为宽高并按场景回退默认值。
 * 复用约定：默认尺寸与配置键取自 @packages/contracts 的 DEFAULT_THUMBNAIL_SIZE_VALUES 与 THUMBNAIL_SIZE_KEYS。
 * 关键约束：格式严格为 宽x高 正整数且宽高均在 1~10000；缺失或非法值回退对应场景默认尺寸，不做部分宽松解析。
 */
import {
    DEFAULT_THUMBNAIL_SIZE_VALUES,
    THUMBNAIL_SIZE_KEYS,
    type ThumbnailScene,
    type ThumbnailSizeKey,
    type ThumbnailSizeValue,
} from '@packages/contracts'

const SIZE_PATTERN = /^(\d{1,5})x(\d{1,5})$/iu
const MIN_SIZE = 1
const MAX_SIZE = 10000

function parseExact(value: string): ThumbnailSizeValue | null {
    const match = SIZE_PATTERN.exec(value.trim())
    if (match === null) return null
    const width = Number(match[1])
    const height = Number(match[2])
    if (width < MIN_SIZE || width > MAX_SIZE || height < MIN_SIZE || height > MAX_SIZE) return null
    return { width, height }
}

/** 解析单个 WxH 配置值；缺失或非法时回退该配置键的默认尺寸 */
export function parseThumbnailSize(value: string | null | undefined, key: ThumbnailSizeKey): ThumbnailSizeValue {
    if (typeof value === 'string') {
        const parsed = parseExact(value)
        if (parsed !== null) return parsed
    }
    return DEFAULT_THUMBNAIL_SIZE_VALUES[key]
}

/** 把公开配置值按文章、页面、分类、标签解析为对应显示尺寸 */
export function resolveThumbnailSizes(
    values: Readonly<Record<string, string | null | undefined>>,
): Readonly<Record<ThumbnailScene, ThumbnailSizeValue>> {
    return {
        post: parseThumbnailSize(values[THUMBNAIL_SIZE_KEYS.post], THUMBNAIL_SIZE_KEYS.post),
        page: parseThumbnailSize(values[THUMBNAIL_SIZE_KEYS.page], THUMBNAIL_SIZE_KEYS.page),
        category: parseThumbnailSize(values[THUMBNAIL_SIZE_KEYS.category], THUMBNAIL_SIZE_KEYS.category),
        tag: parseThumbnailSize(values[THUMBNAIL_SIZE_KEYS.tag], THUMBNAIL_SIZE_KEYS.tag),
    }
}
