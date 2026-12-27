/**
 * 静态站点列表页类型：新建站点表单数据与初始状态。
 * 复用约定：表单数据独立于 DTO，提交时映射为 SiteCreateInput；存储统一使用 CloudBase 默认云存储桶。
 * 关键约束：slug 须符合小写字母开头与连字符格式。
 */

export interface SiteCreateFormData {
    slug: string
    name: string
    domain: string
    cdnDomain: string
}

export const INITIAL_SITE_CREATE_FORM: SiteCreateFormData = {
    slug: '',
    name: '',
    domain: '',
    cdnDomain: '',
}
