/**
 * 系统配置可添加项目录测试：覆盖分类展示、已存在项过滤与空分类隐藏。
 * 复用约定：直接调用纯函数 buildOptionCatalog，不依赖组件渲染或网络请求。
 * 关键约束：已创建的配置键不得出现在下拉中；全部已建的分类不得出现在目录中。
 */
import { describe, expect, it } from 'vitest'
import {
    IMAGE_GROUP_KEY,
    IMAGE_GROUP_TITLE,
    IMAGE_PROCESS_OPTION_KEYS,
    THUMBNAIL_SIZE_OPTION_KEYS,
    type OptionDefinition,
} from '@packages/contracts'
import {
    buildOptionCatalog,
    GENERAL_GROUP_KEY,
    GENERAL_GROUP_TITLE,
    validateFormValue,
} from '../apps/src/pages/Options/optionCatalog'

const MERCHANT_OPTIONS: readonly OptionDefinition[] = [
    {
        key: 'merchant_api_limit',
        group: 'merchant',
        desc: '商户接口限流阈值',
        valueType: 'number',
        defaultValue: '100',
    },
    { key: 'merchant_notice', group: 'merchant', desc: '商户公告文案', valueType: 'text', defaultValue: '欢迎光临' },
]
const MENU_GROUPS = [{ key: 'merchant', title: '商户配置' }]

describe('buildOptionCatalog', () => {
    it('无自定义模块时显示基本信息与图片处理分类', () => {
        const groups = buildOptionCatalog([], [], [])
        expect(groups).toHaveLength(2)
        expect(groups[0]?.key).toBe(GENERAL_GROUP_KEY)
        expect(groups[0]?.title).toBe(GENERAL_GROUP_TITLE)
        expect(groups[0]?.items.map((item) => item.key)).toEqual([
            'site_appname',
            'site_slogan',
            'site_author',
            'site_copyright',
            'site_description',
            'site_keywords',
            'default_lang',
            'default_template',
            'log_retention_days',
            'snapshot_retention_days',
        ])
        expect(groups[1]?.key).toBe(IMAGE_GROUP_KEY)
        expect(groups[1]?.title).toBe(IMAGE_GROUP_TITLE)
        expect(groups[1]?.items.map((item) => item.key)).toEqual([
            ...IMAGE_PROCESS_OPTION_KEYS,
            ...THUMBNAIL_SIZE_OPTION_KEYS,
        ])
    })

    it('有自定义模块配置时显示模块分类及标题', () => {
        const groups = buildOptionCatalog(MENU_GROUPS, MERCHANT_OPTIONS, [])
        expect(groups.map((group) => group.title)).toEqual([GENERAL_GROUP_TITLE, IMAGE_GROUP_TITLE, '商户配置'])
        expect(groups[2]?.items).toEqual(MERCHANT_OPTIONS)
    })

    it('已存在的配置项从下拉移除，全部已建的分类不显示', () => {
        const groups = buildOptionCatalog(MENU_GROUPS, MERCHANT_OPTIONS, [
            'site_appname',
            'site_slogan',
            'site_author',
            'site_copyright',
            'site_description',
            'site_keywords',
            'default_lang',
            'default_template',
            'log_retention_days',
            'snapshot_retention_days',
            ...IMAGE_PROCESS_OPTION_KEYS,
            ...THUMBNAIL_SIZE_OPTION_KEYS,
            'merchant_api_limit',
            'merchant_notice',
        ])
        expect(groups).toEqual([])
        const partial = buildOptionCatalog(MENU_GROUPS, MERCHANT_OPTIONS, ['merchant_api_limit'])
        expect(partial.map((group) => group.key)).toEqual([GENERAL_GROUP_KEY, IMAGE_GROUP_KEY, 'merchant'])
        expect(partial[2]?.items.map((item) => item.key)).toEqual(['merchant_notice'])
    })
})

describe('validateFormValue', () => {
    it('按六类格式校验填写值', () => {
        expect(validateFormValue('', 'string', [])).toBe('options.error.valueRequired')
        expect(validateFormValue('abc', 'number', [])).toBe('options.error.valueInvalidNumber')
        expect(validateFormValue('100', 'number', [])).toBeNull()
        expect(validateFormValue('fr', 'select', ['zh-CN', 'en'])).toBe('options.error.valueNotInCandidates')
        expect(validateFormValue('en', 'select', ['zh-CN', 'en'])).toBeNull()
        expect(validateFormValue('en,fr', 'multi_select', ['zh-CN', 'en'])).toBe('options.error.valueNotInCandidates')
        expect(validateFormValue('zh-CN,en', 'multi_select', ['zh-CN', 'en'])).toBeNull()
        expect(validateFormValue('多行\n文本', 'text', [])).toBeNull()
        expect(validateFormValue('cipher', 'secret', [])).toBeNull()
    })
})
