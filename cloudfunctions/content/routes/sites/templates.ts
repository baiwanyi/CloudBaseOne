/**
 * 模板管理路由：内置模板一键激活、模板上传会话、激活三步预检与资源发布、删除未引用模板。
 * 复用约定：内置模板直读函数产物 templates/{name}/ 目录；上传模板走私有桶 zip 包；
 * 激活统一走「三步预检→assets 发布→置 active」公共流程，预检复用 package-guard 与 html-renderer。
 * 关键约束：manifest、词法与样例试渲染任一失败即拒绝激活；历史生成引用的模板资源受保护不清理。
 */
import type { SitePrecheckReport, SiteTemplateItem } from '@packages/contracts'
import { SiteEndpoint } from '@packages/contracts'
import {
    parseBody,
    templateActivateBuiltinSchema,
    templateActivateSchema,
    templateCreateSchema,
    templateDeleteSchema,
} from './fields'
import { handleRoute, readGuards, SITE_PATHS, writeGuards, type ContentRoute } from './shared'
import type { DispatchResult } from 'cloudfunctionone/runtime/middleware'
import { ContentRequestError, okResult, type ContentPayload } from '../../lib/response'
import { loadBuiltinTemplate } from '../../lib/sites/builtin-templates'
import { SITE_LIMITS } from '../../lib/sites/config'
import { renderTemplate } from '../../lib/sites/html-renderer'
import { validateTemplatePackage } from '../../lib/sites/package-guard'
import { getSite, readSystemFallback, toTemplate, type SiteDeps } from '../../lib/sites/site-service'
import { requireTenant } from '../../middleware'

function sampleRender(templates: Readonly<Record<string, string>>): SitePrecheckReport['checks'] {
    const sample = {
        title: '样例标题', excerpt: '样例摘要', slug: 'sample', publicId: 'sample-id',
        url: '/posts/sample', publishedAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z',
        canonicalUrl: 'https://example.com/posts/sample', seoDescription: '样例摘要',
        ogImage: '', contentUrlBase: '/posts/sample/', content: '<p><strong>正文</strong></p>',
        bodyHtml: '<p><strong>正文</strong></p>',
        assetBase: '/theme/1/', footer: '', logo: '', hasPosts: true, hasPages: true,
        site: { title: '样例站点', description: '样例描述', domain: 'example.com', baseUrl: 'https://example.com' },
        posts: [{ title: '文章', excerpt: '', url: '/posts/sample', publishedAt: '2026-01-01T00:00:00Z', slug: 'sample', publicId: 'sample-id' }],
        pages: [{ title: '页面', excerpt: '', url: '/p/sample-id', publishedAt: '2026-01-01T00:00:00Z', slug: 'sample', publicId: 'sample-id' }],
        menu: [{ title: '首页', url: '/' }],
        pagination: { pageNumber: 1, hasNext: false, hasPrev: false, nextUrl: '', prevUrl: '' },
    }
    return Object.entries(templates).map(([name, source]) => {
        try {
            renderTemplate(source, sample, templates)
            return { name: `试渲染：${name}`, passed: true, message: '通过' }
        } catch (error) {
            return { name: `试渲染：${name}`, passed: false, message: error instanceof Error ? error.message : '试渲染失败' }
        }
    })
}

export function createTemplateRoutes(deps: SiteDeps): readonly ContentRoute[] {
    const { rpc, storage } = deps

    /** 激活公共流程：必需站点变量检查、assets 发布公开桶与置 active（预检报告由调用方生成传入） */
    const precheckPublishActivate = async (
        tenantId: number,
        site: Awaited<ReturnType<typeof getSite>>,
        templateId: number,
        template: Pick<SiteTemplateItem, 'name' | 'version' | 'packageKey' | 'checksum'>,
        pkg: ReturnType<typeof validateTemplatePackage>,
        checks: SitePrecheckReport['checks'],
        operator: string,
    ): Promise<Record<string, unknown>> => {
        for (const variable of pkg.manifest.requiredVars ?? []) {
            const [parent, child] = variable.split('.')
            const settings = site.settings as Record<string, unknown>
            const value = parent !== undefined && child !== undefined
                ? (settings[parent] as Record<string, unknown> | undefined)?.[child]
                : settings[variable]
            const fallback = pkg.manifest.defaults?.[variable]
            // 站点设置与模板 defaults 均缺值时回退系统配置（site_appname / site_description），仍为空才判失败
            const systemValue = await readSystemFallback(deps, tenantId, variable)
            if ((value === undefined || value === '') && (fallback === undefined || fallback === '') && systemValue === '') {
                checks.push({ name: `站点变量：${variable}`, passed: false, message: '缺少必需站点变量' })
            }
        }
        const failed = checks.filter((check) => !check.passed)
        if (failed.length > 0) {
            const summary = failed.map((check) => `${check.name}：${check.message}`).join('；')
            throw new ContentRequestError(400, 'SITE_TEMPLATE_PRECHECK_FAILED', `模板激活预检未通过：${summary}`)
        }
        const prefix = `theme/${templateId}/`
        const publishedFiles: string[] = []
        for (const file of pkg.assets) {
            if (!file.path.startsWith('assets/')) continue
            const key = `${prefix}${file.path.slice('assets/'.length)}`
            await storage.publicUpload(key, file.data, '')
            publishedFiles.push(key)
        }
        const data = await rpc.templateUpsert(tenantId, {
            action: 'activate', id: templateId,
            name: template.name, version: template.version,
            packageKey: template.packageKey, checksum: template.checksum,
            manifest: pkg.manifest, publishedFiles,
        }, operator)
        return {
            templateId, publishedPrefix: data.publishedPrefix ?? prefix,
            publishedFiles, precheck: { passed: true, checks },
        }
    }

    return [
        {
            method: 'POST',
            path: SITE_PATHS.templatesList,
            guards: readGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.TEMPLATES_LIST, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    await getSite(deps, tenantId)
                    const items = await rpc.templateList(tenantId)
                    return okResult(ctx.scope, { items })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.templatesCreate,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.TEMPLATES_CREATE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const input = parseBody(templateCreateSchema, ctx.request)
                    await getSite(deps, tenantId)
                    if (input.sizeBytes > SITE_LIMITS.templateMaxBytes) {
                        throw new ContentRequestError(400, 'SITE_BUILD_LIMIT_EXCEEDED', '模板包超过大小上限')
                    }
                    const packageKey = `templates/${Date.now()}-${Math.random().toString(36).slice(2, 10)}.zip`
                    const created = await rpc.templateUpsert(tenantId, {
                        action: 'create', name: input.name,
                        version: input.version, packageKey, checksum: '',
                        manifest: { schemaVersion: 1, name: input.name, version: input.version, pages: {} },
                    }, ctx.scope.uid ?? 'system')
                    const signed = await storage.privateSignedUploadUrl(packageKey)
                    return okResult(ctx.scope, {
                        templateId: created.id, packageKey, signedUrl: signed.signedUrl, token: signed.token,
                    })
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.templatesActivate,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.TEMPLATES_ACTIVATE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { templateId } = parseBody(templateActivateSchema, ctx.request)
                    const row = await rpc.templateGet(tenantId, templateId)
                    if (row === null) throw new ContentRequestError(404, 'NOT_FOUND', '模板版本不存在')
                    const template = toTemplate(row)
                    const site = await getSite(deps, tenantId)
                    const bytes = await storage.privateDownload(template.packageKey)
                    const pkg = validateTemplatePackage(bytes, SITE_LIMITS.templateMaxBytes, SITE_LIMITS.templateMaxFiles)
                    const checks: SitePrecheckReport['checks'] = [
                        { name: '清单校验', passed: true, message: '通过' },
                        ...pkg.precheckChecks,
                        ...sampleRender(pkg.templates),
                    ]
                    const data = await precheckPublishActivate(
                        tenantId, site, templateId, template, pkg, checks, ctx.scope.uid ?? 'system',
                    )
                    return okResult(ctx.scope, data)
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.templatesActivateBuiltin,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.TEMPLATES_ACTIVATE_BUILTIN, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { name } = parseBody(templateActivateBuiltinSchema, ctx.request)
                    const site = await getSite(deps, tenantId)
                    const pkg = loadBuiltinTemplate(name)
                    if (pkg.manifest.name !== name) {
                        throw new ContentRequestError(400, 'SITE_TEMPLATE_BUILTIN_MISMATCH', '模板清单名称与目录不一致')
                    }
                    const packageKey = `builtin/${name}`
                    const created = await rpc.templateUpsert(tenantId, {
                        action: 'create', name: pkg.manifest.name,
                        version: pkg.manifest.version, packageKey, checksum: '',
                        manifest: pkg.manifest,
                    }, ctx.scope.uid ?? 'system')
                    const checks: SitePrecheckReport['checks'] = [
                        { name: '清单校验', passed: true, message: '通过' },
                        ...pkg.precheckChecks,
                        ...sampleRender(pkg.templates),
                    ]
                    const data = await precheckPublishActivate(
                        tenantId, site, created.id,
                        { name: pkg.manifest.name, version: pkg.manifest.version, packageKey, checksum: '' },
                        pkg, checks, ctx.scope.uid ?? 'system',
                    )
                    return okResult(ctx.scope, data)
                }),
        },
        {
            method: 'POST',
            path: SITE_PATHS.templatesDelete,
            guards: writeGuards(),
            handler: async (ctx): Promise<DispatchResult<ContentPayload>> =>
                handleRoute(ctx.scope, SiteEndpoint.TEMPLATES_DELETE, async () => {
                    const tenantId = requireTenant(ctx.scope)
                    const { templateId } = parseBody(templateDeleteSchema, ctx.request)
                    const existing = await rpc.templateGet(tenantId, templateId)
                    if (existing === null) throw new ContentRequestError(404, 'NOT_FOUND', '模板版本不存在')
                    const data = await rpc.templateDelete(tenantId, templateId)
                    if (data.publishedPrefix !== null && data.publishedFiles.length > 0) {
                        await storage.publicRemove(data.publishedFiles)
                    }
                    return okResult(ctx.scope, { id: data.id })
                }),
        },
    ]
}
