/**
 * 商品商城字段字典：商城可见开关与频道频选值。
 * 复用约定：前端表单、契约类型与云函数 zod 校验统一从此文件取值，避免各处硬编码字符串。
 * 关键约束：频道固定为 GENERAL/SEASONAL/CUSTOM 三类，判定函数仅接受精确大写枚举值。
 */

/** 商城频道列表：通用 / 季节 / 自定义 */
export const MALL_CHANNELS = ['GENERAL', 'SEASONAL', 'CUSTOM'] as const

/** 商城频道 */
export type MallChannel = (typeof MALL_CHANNELS)[number]

/** 商城频道中文标签 */
export const MALL_CHANNEL_LABELS: Readonly<Record<MallChannel, string>> = {
    GENERAL: '通用',
    SEASONAL: '季节',
    CUSTOM: '自定义',
}

/** 判断是否为合法商城频道 */
export function isMallChannel(value: unknown): value is MallChannel {
    return value === 'GENERAL' || value === 'SEASONAL' || value === 'CUSTOM'
}

/** 将数据库/接口返回的频道值收窄；非法值回退为 GENERAL */
export function toMallChannel(value: unknown): MallChannel {
    return isMallChannel(value) ? value : 'GENERAL'
}
