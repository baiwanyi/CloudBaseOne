/**
 * 站点元信息解析测试：覆盖 options 优先与常量兜底、非法默认语言回退。
 * 复用约定：直接测 useSiteMeta 导出的纯函数，不加载 React 组件与网络请求。
 * 关键约束：空白值与非法语言不得覆盖常量兜底值。
 */
import { describe, expect, it } from 'vitest'
import { resolveSiteMeta } from '../apps/src/hooks/useSiteMeta'
import { APP_INFO } from '../apps/src/utils/constants'

describe('resolveSiteMeta', () => {
    it('options 完整时优先使用站点名、作者与默认语言', () => {
        expect(
            resolveSiteMeta({
                site_appname: '示例站点',
                site_slogan: '示例口号',
                site_author: '示例作者',
                site_copyright: '© 2027 「appname」. All rights reserved.',
                site_description: '站点描述',
                site_keywords: '关键词',
                default_lang: 'en',
            }),
        ).toEqual({
            name: '示例站点',
            slogan: '示例口号',
            author: '示例作者',
            copyright: '© 2027 示例站点. All rights reserved.',
            description: '站点描述',
            keywords: '关键词',
            defaultLang: 'en',
        })
    })

    it('缺失或空白时回退 APP_INFO 与 DEFAULT_LANG', () => {
        expect(
            resolveSiteMeta({
                site_appname: '   ',
                site_slogan: '   ',
                site_author: null,
                default_lang: null,
            }),
        ).toEqual({
            name: APP_INFO.name,
            slogan: APP_INFO.slogan,
            author: APP_INFO.author,
            copyright: `© 2027 ${APP_INFO.name}. All rights reserved.`,
            description: null,
            keywords: null,
            defaultLang: 'zh-CN',
        })
    })

    it('非法默认语言回退 zh-CN', () => {
        expect(resolveSiteMeta({ default_lang: 'fr' }).defaultLang).toBe('zh-CN')
    })
})
