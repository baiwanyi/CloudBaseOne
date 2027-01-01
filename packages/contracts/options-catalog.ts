/**
 * 系统配置可添加项目录契约：前后端共享的值类型、配置定义与系统预设元数据。
 * 复用约定：云函数播种与前端管理页下拉均从本契约读取，避免两处维护默认值与候选值。
 * 关键约束：值类型固定为六种展示格式，密钥类配置不在前端目录声明候选值或默认值。
 */
export type OptionValueTypeName = 'string' | 'number' | 'select' | 'multi_select' | 'text' | 'secret'

/** 可添加配置项定义：不含加密实现细节，供目录展示与创建表单使用 */
export interface OptionDefinition {
    key: string
    group: string
    desc: string
    valueType: OptionValueTypeName
    defaultValue?: string
    candidates?: readonly string[]
}

export const IMAGE_GROUP_KEY = 'image_settings'
export const IMAGE_GROUP_TITLE = '图片设置'

/** 图片基础处理配置键：供公开白名单、前端 URL 构建与文档共用 */
export const IMAGE_PROCESS_OPTION_KEYS: readonly string[] = Object.freeze([
    'image_thumbnail_mode',
    'image_thumbnail_width',
    'image_thumbnail_height',
    'image_crop_mode',
    'image_crop_width',
    'image_crop_height',
    'image_crop_offset_x',
    'image_crop_offset_y',
    'image_crop_gravity',
    'image_rotate',
    'image_format',
    'image_quality',
    'image_blur_radius',
    'image_blur_sigma',
    'image_sharpen',
])

/** 缩略图显示尺寸场景到配置键的映射：文章、页面、分类、标签 */
export const THUMBNAIL_SIZE_KEYS = {
    post: 'post_thumbnail_size',
    page: 'page_thumbnail_size',
    category: 'category_thumbnail_size',
    tag: 'tag_thumbnail_size',
} as const

export type ThumbnailScene = keyof typeof THUMBNAIL_SIZE_KEYS
export type ThumbnailSizeKey = (typeof THUMBNAIL_SIZE_KEYS)[ThumbnailScene]

/** 缩略图尺寸配置键清单：供公开白名单、种子与批量读取共用（值为 WxH 文本） */
export const THUMBNAIL_SIZE_OPTION_KEYS: readonly ThumbnailSizeKey[] = Object.freeze(Object.values(THUMBNAIL_SIZE_KEYS))

/** 缩略图显示尺寸（像素） */
export interface ThumbnailSizeValue {
    readonly width: number
    readonly height: number
}

/** 缩略图默认显示尺寸：文章/页面 800x800，分类/标签 300x300 */
export const DEFAULT_THUMBNAIL_SIZE_VALUES: Readonly<Record<ThumbnailSizeKey, ThumbnailSizeValue>> = Object.freeze({
    post_thumbnail_size: { width: 800, height: 800 },
    page_thumbnail_size: { width: 800, height: 800 },
    category_thumbnail_size: { width: 300, height: 300 },
    tag_thumbnail_size: { width: 300, height: 300 },
})

/** 基本信息与图片设置分类下的系统预设定义 */
export const DEFAULT_TEMPLATE_OPTION_KEY = 'default_template'

export const SYSTEM_OPTION_DEFINITIONS: readonly OptionDefinition[] = Object.freeze([
    {
        key: 'site_appname',
        group: 'general',
        desc: '站点应用名称（公开元信息）',
        valueType: 'string',
        defaultValue: 'CloudbaseOne',
    },
    {
        key: 'site_slogan',
        group: 'general',
        desc: '站点口号（公开元信息，显示在页面标题中）',
        valueType: 'string',
        defaultValue: '又一个 CloudbaseOne 站点',
    },
    {
        key: 'site_author',
        group: 'general',
        desc: '站点作者（公开元信息）',
        valueType: 'string',
        defaultValue: 'Baiwanyi',
    },
    {
        key: 'site_copyright',
        group: 'general',
        desc: '版权信息（公开元信息，显示在登录页底部，支持「appname」占位符）',
        valueType: 'string',
        defaultValue: '© 2027 「appname」. All rights reserved.',
    },
    {
        key: 'site_description',
        group: 'general',
        desc: '站点描述（公开元信息）',
        valueType: 'string',
        defaultValue: '基于 CloudBase 的应用底座',
    },
    {
        key: 'site_keywords',
        group: 'general',
        desc: '站点关键词（公开元信息）',
        valueType: 'string',
        defaultValue: 'CloudBase,应用底座',
    },
    {
        key: 'default_lang',
        group: 'general',
        desc: '默认语言',
        valueType: 'select',
        defaultValue: 'zh-CN',
        candidates: ['zh-CN', 'en'],
    },
    {
        key: DEFAULT_TEMPLATE_OPTION_KEY,
        group: 'general',
        desc: '前台渲染兜底模板（模板名称，站点未激活模板时用于内容预览与站点生成）',
        valueType: 'string',
        defaultValue: 'qingzhou',
    },
    {
        key: 'image_thumbnail_mode',
        group: IMAGE_GROUP_KEY,
        desc: '图片缩放模式（off 不缩放 / scale 百分比 / width 指定宽度 / max 限定最大宽高 / force 强制宽高）',
        valueType: 'select',
        defaultValue: 'off',
        candidates: ['off', 'scale', 'width', 'max', 'force'],
    },
    {
        key: 'image_thumbnail_width',
        group: IMAGE_GROUP_KEY,
        desc: '缩放宽度或百分比（scale 1~1000，其余 1~10000）',
        valueType: 'number',
        defaultValue: '0',
    },
    {
        key: 'image_thumbnail_height',
        group: IMAGE_GROUP_KEY,
        desc: '缩放高度（max/force 模式 1~10000）',
        valueType: 'number',
        defaultValue: '0',
    },
    {
        key: 'image_crop_mode',
        group: IMAGE_GROUP_KEY,
        desc: '图片裁剪模式（off 不裁剪 / cut 自定义偏移裁剪 / crop 缩放裁剪）',
        valueType: 'select',
        defaultValue: 'off',
        candidates: ['off', 'cut', 'crop'],
    },
    {
        key: 'image_crop_width',
        group: IMAGE_GROUP_KEY,
        desc: '裁剪目标宽度（1~10000）',
        valueType: 'number',
        defaultValue: '0',
    },
    {
        key: 'image_crop_height',
        group: IMAGE_GROUP_KEY,
        desc: '裁剪目标高度（1~10000）',
        valueType: 'number',
        defaultValue: '0',
    },
    {
        key: 'image_crop_offset_x',
        group: IMAGE_GROUP_KEY,
        desc: '自定义裁剪水平偏移（0~9999）',
        valueType: 'number',
        defaultValue: '0',
    },
    {
        key: 'image_crop_offset_y',
        group: IMAGE_GROUP_KEY,
        desc: '自定义裁剪垂直偏移（0~9999）',
        valueType: 'number',
        defaultValue: '0',
    },
    {
        key: 'image_crop_gravity',
        group: IMAGE_GROUP_KEY,
        desc: '缩放裁剪锚点',
        valueType: 'select',
        defaultValue: 'center',
        candidates: ['center', 'north', 'south', 'east', 'west', 'northwest', 'northeast', 'southwest', 'southeast'],
    },
    {
        key: 'image_rotate',
        group: IMAGE_GROUP_KEY,
        desc: '顺时针旋转角度（0~360，0 不旋转）',
        valueType: 'number',
        defaultValue: '0',
    },
    {
        key: 'image_format',
        group: IMAGE_GROUP_KEY,
        desc: '目标图片格式（src 保持原格式）',
        valueType: 'select',
        defaultValue: 'src',
        candidates: ['src', 'jpg', 'png', 'webp', 'gif', 'bmp'],
    },
    {
        key: 'image_quality',
        group: IMAGE_GROUP_KEY,
        desc: '绝对质量（1~100，0 不启用；仅 JPG/WEBP 生效）',
        valueType: 'number',
        defaultValue: '0',
    },
    {
        key: 'image_blur_radius',
        group: IMAGE_GROUP_KEY,
        desc: '高斯模糊半径（1~50，与标准差同时配置生效）',
        valueType: 'number',
        defaultValue: '0',
    },
    {
        key: 'image_blur_sigma',
        group: IMAGE_GROUP_KEY,
        desc: '高斯模糊标准差（1~50，与半径同时配置生效）',
        valueType: 'number',
        defaultValue: '0',
    },
    {
        key: 'image_sharpen',
        group: IMAGE_GROUP_KEY,
        desc: '锐化强度（10~300，0 不启用）',
        valueType: 'number',
        defaultValue: '0',
    },
    {
        key: THUMBNAIL_SIZE_KEYS.post,
        group: IMAGE_GROUP_KEY,
        desc: '文章缩略图显示尺寸（宽x高，格式 WxH，默认 800x800）',
        valueType: 'string',
        defaultValue: '800x800',
    },
    {
        key: THUMBNAIL_SIZE_KEYS.page,
        group: IMAGE_GROUP_KEY,
        desc: '页面缩略图显示尺寸（宽x高，格式 WxH，默认 800x800）',
        valueType: 'string',
        defaultValue: '800x800',
    },
    {
        key: THUMBNAIL_SIZE_KEYS.category,
        group: IMAGE_GROUP_KEY,
        desc: '分类缩略图显示尺寸（宽x高，格式 WxH，默认 300x300）',
        valueType: 'string',
        defaultValue: '300x300',
    },
    {
        key: THUMBNAIL_SIZE_KEYS.tag,
        group: IMAGE_GROUP_KEY,
        desc: '标签缩略图显示尺寸（宽x高，格式 WxH，默认 300x300）',
        valueType: 'string',
        defaultValue: '300x300',
    },
    {
        key: 'log_retention_days',
        group: 'general',
        desc: '操作日志保留天数（1~3650，默认 90）',
        valueType: 'number',
        defaultValue: '90',
    },
    {
        key: 'snapshot_retention_days',
        group: 'general',
        desc: '数据快照保留天数（1~3650，默认 30）',
        valueType: 'number',
        defaultValue: '30',
    },
])
