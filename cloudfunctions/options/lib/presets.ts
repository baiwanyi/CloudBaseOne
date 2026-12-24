/**
 * 系统配置初始化预设：声明初始化时播种的默认配置项。
 * 复用约定：结构遵循本函数 OptionPreset，播种复用 seedOptions；运行时校验与动态配置读写不依赖本列表。
 * 关键约束：键名全局唯一，encrypt 项标记 secret 并加密存储，公开键受 PUBLIC_OPTION_KEYS 白名单约束。
 */
import { IMAGE_GROUP_KEY, IMAGE_GROUP_TITLE, SYSTEM_OPTION_DEFINITIONS } from '@packages/contracts'
import type { OptionPreset } from './types'

export const GROUP_LABELS: Readonly<Record<string, string>> = Object.freeze({
    general: '基本设置',
    [IMAGE_GROUP_KEY]: IMAGE_GROUP_TITLE,
})

export const CONFIG_PRESETS: readonly OptionPreset[] = Object.freeze(
    SYSTEM_OPTION_DEFINITIONS.map((definition) => ({
        ...definition,
        encrypt: false,
        scope: 'public' as const,
    })),
)

export const PRESET_BY_KEY: ReadonlyMap<string, OptionPreset> = new Map(
    CONFIG_PRESETS.map((preset) => [preset.key, preset]),
)
