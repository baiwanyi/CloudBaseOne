/**
 * 内容管理页业务类型：定义内容与分类的表单数据及初始状态。
 * 复用约定：表单字段与 ContentUpsertInput、termsSchema 契约对齐，由页面私有 Hook 与布局组件共用。
 * 关键约束：表单为只读状态对象；正文不在此处，由块编辑器序列化后随保存提交；分类标签以 term_taxonomy id 列表保存在 termIds；分类标识仅允许小写字母、数字与单个连字符分隔。
 */
import type { PostType } from '@packages/contracts'

export interface ContentFormData {
    id: number | null
    postType: PostType
    slug: string
    title: string
    excerpt: string
    thumbnail: string
    termIds: number[]
}

export const EMPTY_CONTENT_FORM: ContentFormData = {
    id: null,
    postType: 'post',
    slug: '',
    title: '',
    excerpt: '',
    thumbnail: '',
    termIds: [],
}

export type TermTaxonomy = 'category' | 'tag'

export interface TermFormData {
    name: string
    slug: string
    description: string
    thumbnail: string
}

export const EMPTY_TERM_FORM: TermFormData = { name: '', slug: '', description: '', thumbnail: '' }
