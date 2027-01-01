/**
 * 内容编辑页路径工具：集中拼装 /post/{publicId}?postType=... 跳转地址。
 * 复用约定：内容列表页与登录轮播页共用本函数，编码规则随路径约定集中维护。
 * 关键约束：publicId 必须经 encodeURIComponent 编码后进入路径；postType 仅接受受限类型标识直接作为查询值。
 */
import type { PostType } from '@packages/contracts'

export function buildPostEditorPath(publicId: string, postType: PostType): string {
    return `/post/${encodeURIComponent(publicId)}?postType=${postType}`
}
