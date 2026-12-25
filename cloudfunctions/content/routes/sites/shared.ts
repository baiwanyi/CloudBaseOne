/**
 * 站点路由公共构造：复用内容函数的守卫链、响应包络与路由类型，仅声明站点专属路径表。
 * 复用约定：管理面复用 adminGuards 并指定 site:read / site:update；内部下架回调使用服务间令牌守卫。
 * 关键约束：站点路径统一挂 /content/sites 下；租户与 action 由内容函数公共守卫回填。
 */
import { SitePermission } from '@packages/contracts'
import type { SessionAuthStore } from '../../lib/session-auth'
import type { HttpGuard } from 'cloudfunctionone/runtime/middleware'
import {
    createCidrGuard,
    createInternalGuard,
    createJsonGuard,
    createTenantGuard,
    type ContentScope,
} from '../../middleware'
import { adminGuards, handleRoute, type ContentRoute } from '../shared'

export type { ContentRoute }

/** 函数内路由路径：与 pathPrefix=/content 拼接后对应契约端点 */
export const SITE_PATHS = {
    list: '/sites/list',
    create: '/sites/create',
    get: '/sites/get',
    update: '/sites/update',
    delete: '/sites/delete',
    templatesList: '/sites/templates/list',
    templatesCreate: '/sites/templates/create',
    templatesActivate: '/sites/templates/activate',
    templatesDelete: '/sites/templates/delete',
    contentsList: '/sites/contents/list',
    contentsLink: '/sites/contents/link',
    contentsUnlink: '/sites/contents/unlink',
    contentsRender: '/sites/contents/render',
    contentsSyncUnpublished: '/sites/contents/sync-unpublished',
    buildsList: '/sites/builds/list',
    buildsPages: '/sites/builds/pages',
    buildsPreview: '/sites/builds/preview',
    buildsPublish: '/sites/builds/publish',
    buildsRollback: '/sites/builds/rollback',
    pagesCreateUpload: '/sites/pages/create-upload',
    pagesPublish: '/sites/pages/publish',
    internalUnpublish: '/sites/internal/unpublish',
} as const

export function readGuards(store: SessionAuthStore): readonly HttpGuard<ContentScope>[] {
    return adminGuards(store, SitePermission.READ)
}

export function writeGuards(store: SessionAuthStore): readonly HttpGuard<ContentScope>[] {
    return adminGuards(store, SitePermission.UPDATE)
}

export function internalGuards(): readonly HttpGuard<ContentScope>[] {
    return [createCidrGuard(), createJsonGuard(), createInternalGuard(), createTenantGuard()]
}

export { handleRoute }
