/**
 * 媒体库页面类型：筛选值、改名表单与分页常量。
 * 复用约定：页面私有业务类型集中于本文件，组件 Props 留在各自组件文件内。
 * 关键约束：筛选前缀与 contentAdminService.mediaList 的 p_mime_type 前缀匹配口径一致。
 */
export type MediaFilter = 'all' | 'image/' | 'video/' | 'application/'

export interface MediaRenameForm {
    title: string
}

export const MEDIA_RESOURCE_KEY = 'media'
export const MEDIA_PAGE_SIZE = 20
