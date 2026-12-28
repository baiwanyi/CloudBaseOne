/**
 * 消费端开放 API 设置与清单：集中声明已开放端点，供开放清单与权限自省共用。
 * 复用约定：PUBLIC_API_ENDPOINTS 由 OPEN_API_SETTINGS 派生，新增公开端点只需追加一条声明。
 * 关键约束：仅收录公开只读端点，不含管理面、内部密钥与写端点；设置合法性由 @packages/fn 的 assertApiSettings 校验。
 */
import type { ApiSetting } from './api-settings'

/** 开放端点描述：路径为含云函数前缀的完整路径 */
export interface PublicApiEndpoint {
    readonly method: 'POST' | 'GET' | 'DELETE'
    readonly path: string
    readonly group: 'service' | 'options' | 'content' | 'auth' | 'system' | 'modules'
    readonly summary: string
}

/** 开放端点声明：path 为云函数内相对路径，group 决定网关前缀 */
export const OPEN_API_SETTINGS: readonly ApiSetting[] = Object.freeze([
    {
        method: 'POST',
        path: '/file/modules',
        group: 'service',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取已启用的文件归属模块目录',
    },
    {
        method: 'POST',
        path: '/file/upload-policy',
        group: 'service',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取上传大小、类型与有效期策略',
    },
    {
        method: 'POST',
        path: '/file/signed-url',
        group: 'service',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取文件临时访问链接',
    },
    {
        method: 'POST',
        path: '/public/batch',
        group: 'options',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '批量读取公开配置值',
    },
    {
        method: 'POST',
        path: '/public/catalog',
        group: 'options',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取公开可消费的配置项目录',
    },
    {
        method: 'POST',
        path: '/public/schema',
        group: 'options',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取公开配置项的 JSON Schema 描述',
    },
    {
        method: 'POST',
        path: '/public/post-types',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取公开内容类型及其能力定义',
    },
    {
        method: 'POST',
        path: '/public/list',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取已发布公开内容列表',
    },
    {
        method: 'POST',
        path: '/public/detail',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取已发布公开内容详情',
    },
    {
        method: 'POST',
        path: '/public/terms',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取公开分类术语',
    },
    {
        method: 'POST',
        path: '/public/menus',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取公开菜单',
    },
    {
        method: 'POST',
        path: '/public/query',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '统一只读查询已发布公开内容',
    },
    {
        method: 'POST',
        path: '/public/search/log',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '上报搜索关键词',
    },
    {
        method: 'POST',
        path: '/public/search/hot',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取搜索热词',
    },
    {
        method: 'POST',
        path: '/public/announcements',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取公开公告列表',
    },
    {
        method: 'POST',
        path: '/public/mini-program/items',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取小程序公开条目',
    },
    {
        method: 'POST',
        path: '/public/page/get',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取公开静态页面',
    },
    {
        method: 'POST',
        path: '/sites/public/resolve',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '按 slug 解析已发布站点内容',
    },
    {
        method: 'POST',
        path: '/sites/public/manifest',
        group: 'content',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取站点发布清单与页面校验值',
    },
    {
        method: 'POST',
        path: '/public/permissions',
        group: 'auth',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取当前身份权限码与开放端点清单',
    },
    {
        method: 'POST',
        path: '/public/health',
        group: 'system',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '轻量存活探测',
    },
    {
        method: 'POST',
        path: '/public/openapi',
        group: 'system',
        auth: 'public',
        rateKind: 'public',
        isOpen: true,
        summary: '获取开放端点清单',
    },
])

/** 从开放设置派生的消费端清单 */
export const PUBLIC_API_ENDPOINTS: readonly PublicApiEndpoint[] = OPEN_API_SETTINGS.filter(
    (setting) => setting.isOpen === true,
).map((setting) => ({
    method: setting.method,
    path: `/${setting.group}${setting.path}`,
    group: setting.group,
    summary: setting.summary,
}))
