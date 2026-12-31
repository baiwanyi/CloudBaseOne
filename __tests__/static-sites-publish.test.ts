/**
 * 静态站点发布状态机单元测试：覆盖快照生成、预览隔离、差异发布、失败补偿、增量同步、下架与回滚。
 * 复用约定：以内存 SiteRpc 与 SiteStorage 注入 SiteDeps，不依赖云函数运行时与真实云环境。
 * 关键约束：异常用例覆盖发布失败补偿与并发冲突 409；验证回滚同时还原模板页面与独立上传页面。
 */
import { describe, expect, it } from 'vitest'
import type { ContentFunctionConfig } from '../cloudfunctions/content/lib/config'
import type { SiteRpc } from '../cloudfunctions/content/lib/sites/rpc'
import type { SiteStorage } from '../cloudfunctions/content/lib/sites/storage'
import { ContentRequestError } from '../cloudfunctions/content/lib/response'
import { SITE_LIMITS } from '../cloudfunctions/content/lib/sites/config'
import { renderContentPreview } from '../cloudfunctions/content/lib/sites/preview-service'
import {
    assertNoBuildInProgress,
    publishBuild,
    renderSingleContent,
    rollbackBuild,
    unpublishContent,
} from '../cloudfunctions/content/lib/sites/publish-service'
import { applySystemSettingFallbacks, createPreview, generateSnapshot, type SiteDeps } from '../cloudfunctions/content/lib/sites/site-service'
import { contentPreviewSchema, parseBody } from '../cloudfunctions/content/routes/sites/fields'

interface FakeSite {
    id: number
    slug: string
    name: string
    bucket: string
    privateBucket: string
    domain: string | null
    settings: Record<string, unknown>
    activeTemplateId: number | null
    currentBuildId: number | null
    status: string
}
interface FakeTemplate {
    id: number
    siteId: number
    name: string
    version: string
    packageKey: string
    manifest: Record<string, unknown>
    publishedFiles: string[]
    status: string
}
interface FakeBuild {
    id: number
    siteId: number
    status: string
    source: string
    templateId: number | null
    snapshotPrefix: string
    diffSummary: unknown
    pageCount: number
    totalBytes: number
}
interface FakePage {
    buildId: number
    path: string
    objectKey: string
    sizeBytes: number
    checksum: string
    source: string
    contentId: number | null
}
interface FakeContent {
    id: number
    siteId: number
    postId: number
    publicId: string
    contentType: string
    title: string
    slug: string
    mode: string
    status: string
    path: string | null
    objectKey: string | null
    renderedFiles: string[]
}
interface FakePost {
    id: number
    publicId: string
    postType: string
    slug: string
    title: string
    excerpt: string
    content: string
    status: string
    visibility: string
    publishedAt: string | null
    updatedAt: string
}

function makeZip(entries: Array<{ path: string; content: string }>): Uint8Array {
    const encoder = new TextEncoder()
    const locals: Uint8Array[] = []
    const centrals: Uint8Array[] = []
    let offset = 0
    for (const entry of entries) {
        const name = encoder.encode(entry.path)
        const body = encoder.encode(entry.content)
        const local = new Uint8Array(30 + name.length)
        const lv = new DataView(local.buffer)
        lv.setUint32(0, 0x04034b50, true)
        lv.setUint16(4, 20, true)
        lv.setUint16(8, 0, true)
        lv.setUint32(14, body.length, true)
        lv.setUint32(18, body.length, true)
        lv.setUint16(26, name.length, true)
        local.set(name, 30)
        locals.push(local, body)
        const central = new Uint8Array(46 + name.length)
        const cv = new DataView(central.buffer)
        cv.setUint32(0, 0x02014b50, true)
        cv.setUint16(4, 20, true)
        cv.setUint16(6, 20, true)
        cv.setUint16(10, 0, true)
        cv.setUint32(20, body.length, true)
        cv.setUint32(24, body.length, true)
        cv.setUint16(28, name.length, true)
        cv.setUint32(42, offset, true)
        central.set(name, 46)
        centrals.push(central)
        offset += local.length + body.length
    }
    const eocd = new Uint8Array(22)
    const ev = new DataView(eocd.buffer)
    ev.setUint32(0, 0x06054b50, true)
    ev.setUint16(8, entries.length, true)
    ev.setUint16(10, entries.length, true)
    ev.setUint32(
        12,
        centrals.reduce((sum, item) => sum + item.length, 0),
        true,
    )
    ev.setUint32(16, offset, true)
    return new Uint8Array([
        ...locals.flatMap((item) => Array.from(item)),
        ...centrals.flatMap((item) => Array.from(item)),
        ...eocd,
    ])
}

class FakeStorage implements SiteStorage {
    readonly publicObjects = new Map<string, Uint8Array>()
    readonly privateObjects = new Map<string, Uint8Array>()
    failPublicUpload = false

    publicUpload(objectKey: string, body: string | Uint8Array): Promise<void> {
        if (this.failPublicUpload) throw new ContentRequestError(502, 'SITE_STORAGE_FAILED', '模拟写入失败')
        this.publicObjects.set(objectKey, typeof body === 'string' ? new TextEncoder().encode(body) : body)
        return Promise.resolve()
    }
    publicDownload(objectKey: string): Promise<Uint8Array> {
        const value = this.publicObjects.get(objectKey)
        if (value === undefined) throw new ContentRequestError(502, 'SITE_STORAGE_FAILED', '对象不存在')
        return Promise.resolve(value)
    }
    publicRemove(objectKeys: readonly string[]): Promise<void> {
        for (const key of objectKeys) this.publicObjects.delete(key)
        return Promise.resolve()
    }
    publicList(prefix: string): Promise<readonly string[]> {
        return Promise.resolve([...this.publicObjects.keys()].filter((key) => key.startsWith(prefix)))
    }
    publicUrl(objectKey: string): string {
        return `https://site.example.com/${objectKey}`
    }
    privateUpload(objectKey: string, body: string | Uint8Array): Promise<void> {
        this.privateObjects.set(
            objectKey,
            typeof body === 'string' ? new TextEncoder().encode(body) : body,
        )
        return Promise.resolve()
    }
    privateDownload(objectKey: string): Promise<Uint8Array> {
        const value = this.privateObjects.get(objectKey)
        if (value === undefined) throw new ContentRequestError(502, 'SITE_STORAGE_FAILED', '私有对象不存在')
        return Promise.resolve(value)
    }
    privateRemove(objectKeys: readonly string[]): Promise<void> {
        for (const key of objectKeys) this.privateObjects.delete(key)
        return Promise.resolve()
    }
    privateList(prefix: string): Promise<readonly string[]> {
        return Promise.resolve([...this.privateObjects.keys()].filter((key) => key.startsWith(prefix)))
    }
    privateSignedUploadUrl(objectKey: string): Promise<{ signedUrl: string; token: string }> {
        return Promise.resolve({ signedUrl: `https://private.example.com/${objectKey}`, token: 't' })
    }
    privateSignedUrls(
        objectKeys: readonly string[],
        _expires: number,
        prefix = '',
    ): Promise<Record<string, string>> {
        const mapping: Record<string, string> = {}
        for (const key of objectKeys) mapping[key] = `https://private.example.com/${prefix}${key}?sig=1`
        return Promise.resolve(mapping)
    }
}

class FakeRpc implements SiteRpc {
    sites: FakeSite[] = []
    templates: FakeTemplate[] = []
    builds: FakeBuild[] = []
    pages: FakePage[] = []
    contents: FakeContent[] = []
    posts: FakePost[] = []
    /** default_template 配置值：null 表示配置缺失（服务端回落默认模板名） */
    configValue: string | null = null
    /** 按配置键取值的映射：优先于 configValue，供站点变量回退用例使用 */
    configMap: Readonly<Record<string, string>> = {}
    private seq = 100

    private ok<T>(data: T): Promise<T> {
        return Promise.resolve(data)
    }
    private write<T>(data: T): Promise<T> {
        return Promise.resolve(data)
    }

    siteGet(_tenantId: number): Promise<unknown | null> {
        return this.ok(this.sites.find((item) => item.status === 'active') ?? null)
    }
    siteUpsert(_tenantId: number, payload: Record<string, unknown>): Promise<{ id: number }> {
        const site = this.sites[0]!
        Object.assign(site, payload)
        return this.write({ id: site.id })
    }
    templateList(_tenantId: number): Promise<unknown[]> {
        return this.ok(this.templates.filter((item) => item.status !== 'deleted'))
    }
    templateGet(_tenantId: number, templateId: number): Promise<unknown | null> {
        return this.ok(this.templates.find((item) => item.id === templateId) ?? null)
    }
    templateUpsert(): Promise<{ id: number }> {
        return this.write({ id: 1 })
    }
    templateDelete(): Promise<{ id: number; publishedPrefix: string | null; publishedFiles: string[] }> {
        return this.write({ id: 1, publishedPrefix: null, publishedFiles: [] })
    }
    contentList(_tenantId: number): Promise<unknown[]> {
        return this.ok(this.contents.map((item) => ({ ...item })))
    }
    contentGet(_tenantId: number, publicId: string): Promise<unknown | null> {
        return this.ok(this.contents.find((item) => item.publicId === publicId) ?? null)
    }
    contentCandidates(): Promise<unknown[]> {
        return this.ok([])
    }
    contentUpsert(_tenantId: number, payload: Record<string, unknown>): Promise<{ id: number }> {
        const content = this.contents.find((item) => item.publicId === payload['publicId'])
        if (content !== undefined) {
            if ('mode' in payload && typeof payload['mode'] === 'string') content.mode = payload['mode']
            if ('status' in payload && typeof payload['status'] === 'string') content.status = payload['status']
            if ('path' in payload) content.path = typeof payload['path'] === 'string' ? payload['path'] : null
            if ('objectKey' in payload)
                content.objectKey = typeof payload['objectKey'] === 'string' ? payload['objectKey'] : null
            if ('renderedFiles' in payload && Array.isArray(payload['renderedFiles'])) {
                content.renderedFiles = payload['renderedFiles'].filter(
                    (item): item is string => typeof item === 'string',
                )
            }
            return this.write({ id: content.id })
        }
        return this.write({ id: 1 })
    }
    contentDelete(): Promise<{ id: number; path: string | null; objectKey: string | null; renderedFiles: string[] }> {
        return this.write({ id: 1, path: null, objectKey: null, renderedFiles: [] })
    }
    publishedPosts(_tenantId: number, postType: string | null, _limit: number): Promise<unknown[]> {
        const linked = new Map(
            this.contents.map((item) => [item.publicId, item]),
        )
        return this.ok(
            this.posts
                .filter(
                    (item) =>
                        linked.has(item.publicId) &&
                        item.status === 'published' &&
                        item.visibility === 'public' &&
                        (postType === null || item.postType === postType),
                )
                .map((item) => {
                    const content = linked.get(item.publicId)!
                    return {
                        ...item,
                        mode: content.mode,
                        path: content.path,
                        objectKey: content.objectKey,
                        contentId: content.id,
                    }
                }),
        )
    }
    buildCreate(
        _tenantId: number,
        templateId: number | null,
        _settings: Record<string, unknown>,
        snapshotPrefix: string,
    ): Promise<{ id: number; snapshotPrefix: string; previewPrefix: string | null }> {
        if (
            this.builds.some(
                (item) => ['generating', 'previewed', 'publishing'].includes(item.status),
            )
        ) {
            return Promise.reject(new ContentRequestError(409, 'SITE_BUILD_IN_PROGRESS', '已有进行中的生成'))
        }
        const id = ++this.seq
        const fullPrefix = `${snapshotPrefix}${id}/`
        this.builds.push({
            id,
            siteId: 1,
            status: 'generating',
            source: 'generate',
            templateId,
            snapshotPrefix: fullPrefix,
            diffSummary: null,
            pageCount: 0,
            totalBytes: 0,
        })
        return this.write({ id, snapshotPrefix: fullPrefix, previewPrefix: `previews/${id}/` })
    }
    buildGet(_tenantId: number, buildId: number): Promise<unknown | null> {
        return this.ok(this.builds.find((item) => item.id === buildId) ?? null)
    }
    buildList(_tenantId: number, limit: number): Promise<unknown[]> {
        return this.ok(
            this.builds
                .slice(-limit)
                .reverse(),
        )
    }
    buildUpdate(_tenantId: number, buildId: number, payload: Record<string, unknown>): Promise<{ id: number }> {
        const build = this.builds.find((item) => item.id === buildId)
        if (build === undefined) return Promise.reject(new ContentRequestError(404, 'NOT_FOUND', '生成记录不存在'))
        if ('status' in payload && typeof payload['status'] === 'string') build.status = payload['status']
        if ('pageCount' in payload && typeof payload['pageCount'] === 'number') build.pageCount = payload['pageCount']
        if ('totalBytes' in payload && typeof payload['totalBytes'] === 'number')
            build.totalBytes = payload['totalBytes']
        if ('diffSummary' in payload) build.diffSummary = payload['diffSummary']
        if (payload['publish'] === true) {
            for (const other of this.builds) {
                if (
                    other.siteId === build.siteId &&
                    other.id !== buildId &&
                    ['previewed', 'publishing', 'published'].includes(other.status)
                ) {
                    other.status = 'superseded'
                }
            }
            const site = this.sites.find((item) => item.id === build.siteId)!
            site.currentBuildId = buildId
        }
        return this.write({ id: buildId })
    }
    buildPagesReplace(
        _tenantId: number,
        buildId: number,
        pages: readonly {
            path: string
            objectKey: string
            sizeBytes: number
            checksum: string
            source: string
            contentId: number | null
        }[],
    ): Promise<{ count: number }> {
        this.pages = this.pages.filter((item) => item.buildId !== buildId)
        for (const page of pages) this.pages.push({ buildId, ...page })
        return this.write({ count: pages.length })
    }
    buildPagesList(_tenantId: number, buildId: number): Promise<unknown[]> {
        return this.ok(this.pages.filter((item) => item.buildId === buildId))
    }
    protectedTemplateFiles(): Promise<string[]> {
        return this.ok([])
    }
    pendingUnpublishCount(): Promise<number> {
        return this.ok(0)
    }
    configGet(_tenantId: number, key: string): Promise<unknown | null> {
        const mapped = this.configMap[key]
        if (mapped !== undefined) return this.ok({ value: mapped })
        return this.ok(this.configValue === null ? null : { value: this.configValue })
    }
}

function createFixture() {
    const rpc = new FakeRpc()
    const storage = new FakeStorage()
    const config: ContentFunctionConfig = {
        envId: 'test-env',
        region: null,
        apiKey: 'test-key',
        accessKey: 'test-key',
        allowedCidrs: null,
        siteInternalToken: null,
        mediaCdnDomain: null,
        storageBucket: 'site',
    }
    const deps: SiteDeps = { rpc, storage, config }
    const site: FakeSite = {
        id: 1,
        slug: 'main',
        name: '主站',
        bucket: 'site',
        privateBucket: 'site-private',
        domain: 'example.com',
        settings: { title: '我的站点' },
        activeTemplateId: 1,
        currentBuildId: null,
        status: 'active',
    }
    rpc.sites.push(site)
    const templateBytes = makeZip([
        {
            path: 'template.json',
            content: JSON.stringify({
                schemaVersion: 1,
                name: 'starter',
                version: '1.0.0',
                pages: { index: 'index.html', post: 'post.html', page: 'page.html' },
            }),
        },
        {
            path: 'index.html',
            content:
                '<html><head><link rel="stylesheet" href="{{assetBase}}style.css" /></head><body><a href="/posts/hello-world">文章</a></body></html>',
        },
        {
            path: 'post.html',
            content:
                '<html><head><link rel="stylesheet" href="{{assetBase}}style.css" /></head><body><article>{{title}}<div>{{{content}}}</div></article></body></html>',
        },
        { path: 'page.html', content: '<h1>{{title}}</h1>' },
        { path: 'assets/style.css', content: "@font-face{src:url('./fonts/test.woff2')}body{color:red}" },
        { path: 'assets/fonts/test.woff2', content: 'FONT' },
    ])
    storage.privateUpload('templates/1/main.zip', templateBytes)
    rpc.templates.push({
        id: 1,
        siteId: 1,
        name: 'starter',
        version: '1.0.0',
        packageKey: 'templates/1/main.zip',
        manifest: { schemaVersion: 1, pages: { index: 'index.html', post: 'post.html', page: 'page.html' } },
        publishedFiles: ['theme/1/style.css'],
        status: 'active',
    })
    rpc.posts.push(
        {
            id: 10,
            publicId: 'post-uuid',
            postType: 'post',
            slug: 'hello-world',
            title: '文章标题',
            excerpt: '摘要',
            content: '# 正文',
            status: 'published',
            visibility: 'public',
            publishedAt: '2026-12-25T00:00:00Z',
            updatedAt: '2026-12-25T00:00:00Z',
        },
        {
            id: 11,
            publicId: 'page-uuid',
            postType: 'page',
            slug: 'about',
            title: '关于',
            excerpt: '',
            content: '# 关于',
            status: 'published',
            visibility: 'public',
            publishedAt: '2026-12-25T00:00:00Z',
            updatedAt: '2026-12-25T00:00:00Z',
        },
    )
    rpc.contents.push(
        {
            id: 1,
            siteId: 1,
            postId: 10,
            publicId: 'post-uuid',
            contentType: 'post',
            title: '文章标题',
            slug: 'hello-world',
            mode: 'template',
            status: 'published',
            path: '/posts/hello-world',
            objectKey: 'posts/hello-world',
            renderedFiles: [],
        },
        {
            id: 2,
            siteId: 1,
            postId: 11,
            publicId: 'page-uuid',
            contentType: 'page',
            title: '关于',
            slug: 'about',
            mode: 'upload',
            status: 'published',
            path: '/p/page-uuid',
            objectKey: 'p/page-uuid',
            renderedFiles: ['p/page-uuid', 'p/page-uuid/logo.png'],
        },
    )
    storage.publicUpload('p/page-uuid', '<html><img src="/p/page-uuid/logo.png" /></html>')
    storage.publicUpload('p/page-uuid/logo.png', 'PNG')
    storage.publicUpload('theme/1/style.css', 'body{color:red}')
    return { deps, rpc, storage }
}

describe('静态站点生成与发布状态机', () => {
    it('生成快照包含独立上传页面副本，预览链接全部指向私有预览集合', async () => {
        const { deps, storage } = createFixture()
        const site = await (await import('../cloudfunctions/content/lib/sites/site-service')).getSite(deps, 1)
        const snapshot = await generateSnapshot(deps, 1, site, 'tester')
        expect(storage.privateObjects.has(`${snapshot.snapshotPrefix}p/page-uuid`)).toBe(true)
        expect(storage.privateObjects.has(`${snapshot.snapshotPrefix}p/page-uuid/logo.png`)).toBe(true)
        const preview = await createPreview(deps, 1, site, snapshot.buildId)
        expect(preview.indexUrl).toContain('https://private.example.com/previews/')
        expect(preview.links.some((item) => item.path === '/posts/hello-world')).toBe(true)
    })

    it('差异发布成功后写线上对象，失败时补偿恢复上一版本', async () => {
        const { deps, rpc, storage } = createFixture()
        const siteService = await import('../cloudfunctions/content/lib/sites/site-service')
        const site = await siteService.getSite(deps, 1)
        const first = await generateSnapshot(deps, 1, site, 'tester')
        await publishBuild(deps, 1, site, first.buildId)
        expect(storage.publicObjects.get('index.html')).toBeDefined()
        expect(SITE_LIMITS.maxBuildPages).toBeGreaterThan(0)

        rpc.posts[0]!.title = '修改后的标题'
        const second = await generateSnapshot(deps, 1, await siteService.getSite(deps, 1), 'tester')
        const htmlBefore = new TextDecoder().decode(storage.publicObjects.get('posts/hello-world')!)
        storage.failPublicUpload = true
        await expect(publishBuild(deps, 1, await siteService.getSite(deps, 1), second.buildId)).rejects.toThrow(
            '模拟写入失败',
        )
        storage.failPublicUpload = false
        expect(new TextDecoder().decode(storage.publicObjects.get('posts/hello-world')!)).toBe(htmlBefore)
    })

    it('增量渲染与内容下架同步当前快照，回滚同时还原模板与独立上传页面', async () => {
        const { deps, rpc, storage } = createFixture()
        const siteService = await import('../cloudfunctions/content/lib/sites/site-service')
        const site = await siteService.getSite(deps, 1)
        const build = await generateSnapshot(deps, 1, site, 'tester')
        await publishBuild(deps, 1, site, build.buildId)

        const content = siteService.toContent((await rpc.contentGet(1, 'post-uuid'))!)
        rpc.posts[0]!.title = '增量更新标题'
        await renderSingleContent(deps, 1, await siteService.getSite(deps, 1), content, 'tester')
        expect(new TextDecoder().decode(storage.publicObjects.get('posts/hello-world')!)).toContain('增量更新标题')
        const snapshotKey = `${build.snapshotPrefix}posts/hello-world`
        expect(new TextDecoder().decode(storage.privateObjects.get(snapshotKey)!)).toContain('增量更新标题')

        await unpublishContent(deps, 1, await siteService.getSite(deps, 1), 'post-uuid')
        expect(storage.publicObjects.has('posts/hello-world')).toBe(false)
        expect(rpc.pages.some((item) => item.buildId === build.buildId && item.path === '/posts/hello-world')).toBe(
            false,
        )

        await rollbackBuild(deps, 1, await siteService.getSite(deps, 1), build.buildId, 'tester')
        expect(storage.publicObjects.has('p/page-uuid')).toBe(true)
        expect(storage.publicObjects.has('p/page-uuid/logo.png')).toBe(true)
        expect(storage.publicObjects.has('index.html')).toBe(true)
    })

    it('存在进行中生成时拒绝增量渲染并返回 409', async () => {
        const { deps } = createFixture()
        const siteService = await import('../cloudfunctions/content/lib/sites/site-service')
        const site = await siteService.getSite(deps, 1)
        const snapshot = await generateSnapshot(deps, 1, site, 'tester')
        expect(snapshot.buildId).toBeGreaterThan(0)
        await expect(assertNoBuildInProgress(deps, 1)).rejects.toMatchObject({
            code: 'SITE_BUILD_IN_PROGRESS',
            status: 409,
        })
    })
})

describe('内容预览渲染', () => {
    const baseInput = {
        postType: 'post',
        title: '草稿标题',
        slug: 'draft-slug',
        excerpt: '草稿摘要',
        content: '# 草稿正文',
    }

    it('预览入参支持按 publicId 读取与编辑器字段直传两种形态', () => {
        expect(parseBody(contentPreviewSchema, { rawBody: '{"publicId":"p-1","postType":"page"}' })).toEqual({
            publicId: 'p-1',
            postType: 'page',
        })
        expect(parseBody(contentPreviewSchema, { rawBody: '{"title":"草稿"}' })).toMatchObject({
            postType: 'post',
            title: '草稿',
            content: '',
        })
        expect(() => parseBody(contentPreviewSchema, { rawBody: '{"publicId":""}' })).toThrow(ContentRequestError)
    })

    it('按激活模板渲染草稿并内联模板主样式', async () => {
        const { deps } = createFixture()
        const preview = await renderContentPreview(deps, 1, baseInput)

        expect(preview.templateId).toBe(1)
        expect(preview.templateName).toBe('starter')
        expect(preview.html).toContain('草稿标题')
        expect(preview.html).toContain('草稿正文')
        expect(preview.html).toContain(
            '<style>@font-face{src:url("data:font/woff2;base64,Rk9OVA==")}body{color:red}</style>',
        )
        expect(preview.html).not.toContain('style.css')
        expect(preview.html).not.toContain('./fonts/')
    })

    it('页面类型使用页面模板；无激活模板时回退内置预览', async () => {
        const { deps, rpc } = createFixture()
        const page = await renderContentPreview(deps, 1, {
            ...baseInput,
            postType: 'page',
            title: '关于我们',
            content: '# 页面正文',
        })
        expect(page.html).toContain('<h1>关于我们</h1>')
        rpc.sites[0]!.activeTemplateId = null
        const builtin = await renderContentPreview(deps, 1, baseInput)
        expect(builtin.templateId).toBe(0)
        expect(builtin.templateName).toBe('默认模板')
        expect(builtin.html).toContain('草稿标题')
        expect(builtin.html).toContain('草稿正文')
    })

    it('未激活模板时 default_template 配置指定模板名优先使用同名模板兜底', async () => {
        const { deps, rpc, storage } = createFixture()
        rpc.sites[0]!.activeTemplateId = null
        const qingzhouBytes = makeZip([
            {
                path: 'template.json',
                content: JSON.stringify({
                    schemaVersion: 1,
                    name: 'qingzhou',
                    version: '1.0.0',
                    pages: { post: 'post.html' },
                }),
            },
            { path: 'index.html', content: '<html><body>晴昼首页</body></html>' },
            { path: 'post.html', content: '<h1>晴昼：{{title}}</h1>' },
        ])
        storage.privateUpload('templates/1/qingzhou.zip', qingzhouBytes)
        rpc.templates.push({
            id: 2,
            siteId: 1,
            name: 'qingzhou',
            version: '1.0.0',
            packageKey: 'templates/1/qingzhou.zip',
            manifest: { schemaVersion: 1, pages: { post: 'post.html' } },
            publishedFiles: [],
            status: 'active',
        })
        rpc.configValue = 'qingzhou'
        const preview = await renderContentPreview(deps, 1, baseInput)
        expect(preview.templateId).toBe(2)
        expect(preview.templateName).toBe('qingzhou')
        expect(preview.html).toContain('晴昼：草稿标题')
    })

    it('未激活模板且配置缺失时使用默认兜底模板名 qingzhou', async () => {
        const { deps, rpc, storage } = createFixture()
        rpc.sites[0]!.activeTemplateId = null
        const qingzhouBytes = makeZip([
            {
                path: 'template.json',
                content: JSON.stringify({
                    schemaVersion: 1,
                    name: 'qingzhou',
                    version: '1.0.0',
                    pages: { post: 'post.html' },
                }),
            },
            { path: 'index.html', content: '<html><body>晴昼首页</body></html>' },
            { path: 'post.html', content: '<h1>晴昼：{{title}}</h1>' },
        ])
        storage.privateUpload('templates/1/qingzhou.zip', qingzhouBytes)
        rpc.templates.push({
            id: 2,
            siteId: 1,
            name: 'qingzhou',
            version: '1.0.0',
            packageKey: 'templates/1/qingzhou.zip',
            manifest: { schemaVersion: 1, pages: { post: 'post.html' } },
            publishedFiles: [],
            status: 'active',
        })
        expect(rpc.configValue).toBeNull()
        const preview = await renderContentPreview(deps, 1, baseInput)
        expect(preview.templateName).toBe('qingzhou')
        expect(preview.html).toContain('晴昼：草稿标题')
    })

    it('站点设置空元信息回填系统配置 site_* 且非空设置不被覆盖', async () => {
        const { deps, rpc } = createFixture()
        rpc.configMap = {
            site_appname: '系统站点名',
            site_description: '系统描述',
            site_keywords: 'CloudBase,应用底座',
            site_author: '系统作者',
        }
        const filled = await applySystemSettingFallbacks(deps, 1, { title: '', keywords: '' })
        expect(filled.title).toBe('系统站点名')
        expect(filled.description).toBe('系统描述')
        expect(filled.keywords).toBe('CloudBase,应用底座')
        expect(filled.author).toBe('系统作者')
        const kept = await applySystemSettingFallbacks(deps, 1, { title: '站点自己的标题', description: '站点自己的描述' })
        expect(kept.title).toBe('站点自己的标题')
        expect(kept.description).toBe('站点自己的描述')
    })
})
