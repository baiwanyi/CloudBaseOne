/**
 * 静态站点核心库单元测试：覆盖白名单模板渲染、Markdown 安全、ZIP 包校验与页面清单生成。
 * 复用约定：使用 Vitest 直接测试纯函数，不依赖云函数运行时与真实云存储。
 * 关键约束：异常用例需覆盖未知变量、危险协议、路径穿越、内联脚本、相对资源、slug 非法与链接隔离。
 */
import { deflateRawSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import type { SiteTemplateManifest } from '@packages/contracts'
import type { PublishedPost } from '../cloudfunctions/content/lib/sites/generator'
import { readBuiltinTemplate, loadBuiltinTemplate } from '../cloudfunctions/content/lib/sites/builtin-templates'
import {
    buildDiffSummary,
    buildPagePlan,
    renderRobots,
    renderSitemap,
    replacePreviewLinks,
    resolvePostPath,
} from '../cloudfunctions/content/lib/sites/generator'
import { escapeHtml, precheckTemplates, renderTemplate } from '../cloudfunctions/content/lib/sites/html-renderer'
import { markdownToHtml } from '../cloudfunctions/content/lib/sites/markdown'
import {
    validateObjectPath,
    validatePagePackage,
    validateTemplateFiles,
    validateTemplatePackage,
} from '../cloudfunctions/content/lib/sites/package-guard'
import { parseRpcList } from '../cloudfunctions/content/lib/sites/rpc'
import { toSite, toTemplate } from '../cloudfunctions/content/lib/sites/site-service'
import { extractZip } from '../cloudfunctions/content/lib/sites/zip'

interface ZipInput {
    readonly path: string
    readonly content: string
    readonly deflate?: boolean
}

/** 构造最小合法 ZIP 字节用于测试（store 或 deflate） */
function makeZip(entries: readonly ZipInput[]): Uint8Array {
    const encoder = new TextEncoder()
    const localParts: Uint8Array[] = []
    const centralParts: Uint8Array[] = []
    let offset = 0
    for (const entry of entries) {
        const name = encoder.encode(entry.path)
        const raw = encoder.encode(entry.content)
        const body = entry.deflate === true ? new Uint8Array(deflateRawSync(raw)) : raw
        const method = entry.deflate === true ? 8 : 0
        const local = new Uint8Array(30 + name.length)
        const lv = new DataView(local.buffer)
        lv.setUint32(0, 0x04034b50, true)
        lv.setUint16(4, 20, true)
        lv.setUint16(8, method, true)
        lv.setUint32(14, body.length, true)
        lv.setUint32(18, body.length, true)
        lv.setUint16(26, name.length, true)
        local.set(name, 30)
        localParts.push(local, body)

        const central = new Uint8Array(46 + name.length)
        const cv = new DataView(central.buffer)
        cv.setUint32(0, 0x02014b50, true)
        cv.setUint16(4, 20, true)
        cv.setUint16(6, 20, true)
        cv.setUint16(10, method, true)
        cv.setUint32(20, body.length, true)
        cv.setUint32(24, raw.length, true)
        cv.setUint16(28, name.length, true)
        cv.setUint32(42, offset, true)
        central.set(name, 46)
        centralParts.push(central)
        offset += local.length + body.length
    }
    const centralSize = centralParts.reduce((sum, item) => sum + item.length, 0)
    const eocd = new Uint8Array(22)
    const ev = new DataView(eocd.buffer)
    ev.setUint32(0, 0x06054b50, true)
    ev.setUint16(8, entries.length, true)
    ev.setUint16(10, entries.length, true)
    ev.setUint32(12, centralSize, true)
    ev.setUint32(16, offset, true)
    return new Uint8Array([
        ...localParts.flatMap((item) => Array.from(item)),
        ...centralParts.flatMap((item) => Array.from(item)),
        ...eocd,
    ])
}

const MANIFEST: SiteTemplateManifest = {
    schemaVersion: 1,
    name: 'starter',
    version: '1.0.0',
    pages: { index: 'index.html', post: 'post.html' },
    requiredVars: ['title'],
}

const POSTS: readonly PublishedPost[] = [
    {
        id: 1,
        postId: 1,
        publicId: 'uuid-1',
        slug: 'hello-world',
        title: '第一篇文章',
        excerpt: '摘要',
        content: '# 标题',
        postType: 'post',
        status: 'published',
        visibility: 'public',
        path: null,
        objectKey: null,
        mode: 'template',
        publishedAt: '2026-12-25T00:00:00Z',
        updatedAt: '2026-12-25T00:00:00Z',
    },
]

describe('白名单模板渲染器', () => {
    it('转义特殊字符并原样输出正文变量', () => {
        expect(escapeHtml('<a href="x">&\'</a>')).toBe('&lt;a href=&quot;x&quot;&gt;&amp;&#39;&lt;/a&gt;')
        expect(
            renderTemplate('<h1>{{title}}</h1><div>{{{content}}}</div>', {
                title: '<script>',
                content: '<p>正文</p>',
            }),
        ).toBe('<h1>&lt;script&gt;</h1><div><p>正文</p></div>')
    })

    it('支持 each / if / partial 白名单语法', () => {
        const templates = {
            'partials/header.html': '<header>{{site.title}}</header>',
            'index.html':
                '{{> partials/header}}{{#if hasPosts}}<ul>{{#each posts}}<li><a href="{{this.url}}">{{this.title}}</a></li>{{/each}}</ul>{{/if}}',
        }
        const html = renderTemplate(
            templates['index.html'],
            {
                site: { title: '我的站点' },
                hasPosts: true,
                posts: [{ title: '<文章>', url: '/posts/hello-world' }],
            },
            templates,
        )
        expect(html).toBe('<header>我的站点</header><ul><li><a href="/posts/hello-world">&lt;文章&gt;</a></li></ul>')
    })

    it('拒绝未知变量、未知区块与三重花括号非正文变量', () => {
        expect(() => renderTemplate('{{secret}}', { secret: 'x' })).toThrow('未知模板变量')
        expect(() => renderTemplate('{{#each secrets}}{{/each}}', { secrets: [] })).toThrow('未知循环集合')
        expect(() => renderTemplate('{{{secret}}}', { secret: 'x' })).toThrow('只允许输出正文原样变量')
        expect(() => renderTemplate('{{#if hasPosts}}', { hasPosts: true })).toThrow('未闭合区块')
    })

    it('激活词法预检能够发现未定义局部模板', () => {
        const report = precheckTemplates({ 'index.html': '{{> partials/missing.html}}' })
        expect(report.passed).toBe(false)
        expect(report.checks.some((check) => check.message.includes('不存在的局部模板'))).toBe(true)
    })
})

describe('Markdown 转 HTML', () => {
    it('转换标题、列表与 GFM 表格，并透传 HTML 块', async () => {
        const html = await markdownToHtml(
            '# 标题\n\n- 项目\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n<div class="custom">自定义 HTML</div>',
        )
        expect(html).toContain('<h1>标题</h1>')
        expect(html).toContain('<table>')
        expect(html).toContain('<div class="custom">自定义 HTML</div>')
    })

    it('移除 script 元素与 on* 事件属性', async () => {
        const html = await markdownToHtml(
            '<p onclick="alert(1)">段落</p><script>alert(2)</script><img src="/a.png" onerror="alert(3)">',
        )
        expect(html).toContain('<p>段落</p>')
        expect(html).not.toContain('<script')
        expect(html).not.toContain('onclick')
        expect(html).not.toContain('onerror')
        expect(html).toContain('<img src="/a.png">')
    })

    it('拒绝 javascript: 与 data: 协议链接', async () => {
        await expect(markdownToHtml('[点击](javascript:alert(1))')).rejects.toThrow('不允许的链接协议')
        await expect(markdownToHtml('![图](data:image/png;base64,AAA)')).rejects.toThrow('不允许的链接协议')
        await expect(markdownToHtml('<iframe src="javascript:alert(1)"></iframe>')).rejects.toThrow('不允许的链接协议')
    })
})

describe('ZIP 解包与包安全校验', () => {
    it('解包 store 与 deflate 条目', () => {
        const bytes = makeZip([
            { path: 'a.txt', content: 'hello' },
            { path: 'b.txt', content: 'compressed', deflate: true },
        ])
        const entries = extractZip(bytes, 1024, 4096)
        expect(entries.map((item) => item.path)).toEqual(['a.txt', 'b.txt'])
        expect(new TextDecoder().decode(entries[1]?.data)).toBe('compressed')
    })

    it('校验合法模板包并拒绝危险内容', () => {
        const manifest = JSON.stringify(MANIFEST)
        const valid = makeZip([
            { path: 'template.json', content: manifest },
            { path: 'index.html', content: '<h1>{{title}}</h1>' },
            { path: 'post.html', content: '<div>{{{content}}}</div>' },
            { path: 'assets/style.css', content: 'body{}' },
        ])
        const result = validateTemplatePackage(valid, 2097152, 50)
        expect(result.precheckPassed).toBe(true)
        expect(result.assets).toHaveLength(1)
        const inlineScript = makeZip([
            { path: 'template.json', content: manifest },
            { path: 'index.html', content: '<script>alert(1)</script>' },
        ])
        expect(() => validateTemplatePackage(inlineScript, 2097152, 50)).toThrow('禁止内联 script')
    })

    it('拒绝路径穿越、大小写冲突与非法对象键', () => {
        expect(() => validateObjectPath('../secret')).toThrow('不合法')
        expect(() => validateObjectPath('p/../x')).toThrow('不合法')
        const caseConflict = makeZip([
            { path: 'template.json', content: JSON.stringify(MANIFEST) },
            { path: 'index.html', content: '<h1>1</h1>' },
            { path: 'Index.html', content: '<h1>2</h1>' },
        ])
        expect(() => validateTemplatePackage(caseConflict, 2097152, 50)).toThrow('大小写冲突')
    })

    it('独立页面包拒绝相对资源路径，injectBase 时注入 base 标签', () => {
        const pkg = makeZip([
            { path: 'index.html', content: '<head></head><body><img src="logo.png" /></body>' },
            { path: 'logo.png', content: 'binary' },
        ])
        expect(() => validatePagePackage(pkg, 5242880, 50, false, 'uuid-1')).toThrow('相对资源路径')
        const injected = validatePagePackage(pkg, 5242880, 50, true, 'uuid-1')
        expect(injected.html).toContain('<base href="/p/uuid-1/" />')
    })
})

describe('页面清单与预览链接', () => {
    it('生成首页、文章详情、sitemap 与 robots，并对非法 slug 报错', () => {
        const plan = buildPagePlan(7, { title: '站点' }, POSTS, [], MANIFEST, 50, 'example.com', 20, 100)
        expect(plan.pages.map((item) => item.path)).toEqual(['/', '/posts/hello-world', '/sitemap.xml', '/robots.txt'])
        expect(plan.pages[1]?.objectKey).toBe('posts/hello-world')
        expect(renderSitemap(['/', '/posts/hello-world'], 'example.com')).toContain(
            '<loc>https://example.com/posts/hello-world</loc>',
        )
        expect(renderRobots(['/admin'], 'example.com')).toContain('Disallow: /admin')
        expect(() => resolvePostPath('中文 标题', 'uuid-1', {})).toThrow('slug')
        expect(() =>
            buildPagePlan(7, {}, [{ ...POSTS[0]!, slug: 'bad path' }], [], MANIFEST, 50, null, 20, 100),
        ).toThrow('slug')
    })

    it('计算新增/修改/删除差异并仅替换站内预览链接', () => {
        const diff = buildDiffSummary(
            [
                { path: '/', objectKey: 'index.html', checksum: 'a' },
                { path: '/old', objectKey: 'old', checksum: 'b' },
            ],
            [
                { path: '/', objectKey: 'index.html', checksum: 'a2', source: 'generated' },
                { path: '/new', objectKey: 'new', checksum: 'c', source: 'generated' },
            ],
        )
        expect(diff).toEqual({ added: ['/new'], modified: ['/'], removed: ['/old'] })
        const html =
            '<a href="/posts/hello-world">正文</a><img src="/theme/1/style.css" /><a href="https://example.com">外链</a>'
        const replaced = replacePreviewLinks(html, {
            '/posts/hello-world': 'https://private.example/signed?a=1&b=2',
            '/theme/1/style.css': 'https://private.example/style.css',
        })
        expect(replaced).toContain('href="https://private.example/signed?a=1&amp;b=2"')
        expect(replaced).toContain('src="https://private.example/style.css"')
        expect(replaced).toContain('href="https://example.com"')
        expect(replaced).toContain('>正文</a>')
    })
})

describe('内置模板目录', () => {
    it.each([
        {
            name: 'qingzhou',
            assets: [
                'assets/style.css',
                'assets/fonts/Manrope-VariableFont_wght.woff2',
                'assets/fonts/FiraCode-VariableFont_wght.woff2',
            ],
        },
        { name: 'sujian', assets: ['assets/style.css'] },
    ])('$name 目录通过清单、词法与结构校验且全模板可试渲染', ({ name, assets }) => {
        const read = readBuiltinTemplate(name)
        if (read === null) throw new Error(`内置模板目录缺失：${name}`)
        const pkg = validateTemplateFiles(read.files, 2097152, 50)
        expect(pkg.precheckPassed).toBe(true)
        expect(pkg.manifest.schemaVersion).toBe(1)
        expect(pkg.manifest.name).toBe(name)
        expect(Object.keys(pkg.manifest.pages)).toEqual(['index', 'archive', 'post', 'page', 'notFound'])
        expect(Object.keys(pkg.templates)).toEqual(
            expect.arrayContaining([
                'index.html',
                'archive.html',
                'post.html',
                'page.html',
                '404.html',
                'partials/header.html',
                'partials/footer.html',
            ]),
        )
        expect(pkg.assets.map((item) => item.path)).toEqual(expect.arrayContaining(assets))
        const sample = {
            title: '样例',
            excerpt: '摘要',
            publishedAt: '2026-12-25T00:00:00Z',
            site: { title: '默认站点', description: '描述', domain: 'example.com' },
            assetBase: '/theme/1/',
            footer: '页脚',
            hasPosts: true,
            posts: [{ title: '文章', excerpt: '摘要', url: '/posts/sample', publishedAt: '2026-12-25T00:00:00Z' }],
            menu: [{ title: '关于', url: '/p/about' }],
            content: '<p>正文</p>',
            bodyHtml: '<p>正文</p>',
        }
        for (const source of Object.values(pkg.templates)) {
            expect(() => renderTemplate(source, sample, pkg.templates)).not.toThrow()
        }
    })

    it('非法名称与缺失目录被拒绝且不触碰文件系统外路径', () => {
        expect(readBuiltinTemplate('../qingzhou')).toBeNull()
        expect(readBuiltinTemplate('qingzhou/../../etc')).toBeNull()
        expect(readBuiltinTemplate('missing-template')).toBeNull()
        expect(() => loadBuiltinTemplate('missing-template')).toThrow('内置模板不存在')
    })
})

describe('RDB 数字字段容错', () => {
    it('GATEWAY 返回的数字字符串按数值解析（站点与模板标识）', () => {
        const site = toSite({
            id: '2',
            slug: 'main',
            name: '主站点',
            status: 'active',
            bucket: 'cbos',
            privateBucket: 'cbos',
            domainStatus: 'pending',
            activeTemplateId: '1',
            currentBuildId: null,
            createdAt: '',
            updatedAt: '',
        })
        expect(site.id).toBe(2)
        expect(site.activeTemplateId).toBe(1)
        expect(site.currentBuildId).toBeNull()
        const template = toTemplate({
            id: '5',
            name: 'qingzhou',
            version: '1.0.0',
            status: 'active',
            manifest: { schemaVersion: 1, name: 'qingzhou', version: '1.0.0', pages: {} },
        })
        expect(template.id).toBe(5)
    })
})

describe('RPC 列表解包', () => {
    it('兼容裸数组、行数组包裹与空对象', () => {
        expect(parseRpcList([{ id: 1 }, { id: 2 }])).toEqual([{ id: 1 }, { id: 2 }])
        expect(parseRpcList([[{ id: 1 }, { id: 2 }]])).toEqual([{ id: 1 }, { id: 2 }])
        expect(parseRpcList({})).toEqual([])
        expect(parseRpcList(null)).toEqual([])
        expect(parseRpcList([])).toEqual([])
    })
})
