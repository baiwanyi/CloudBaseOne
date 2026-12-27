/**
 * 内容域服务封装：小程序首页模块与公告公开读取。
 * 复用约定：经 utils/request 的 postPublic 调用 /content/public/*，由服务端按租户与有效期过滤。
 * 关键约束：静态页与售后模板须由服务端编译为受信任节点白名单 AST，端侧以 rich-text 受控渲染。
 */
import { postPublic } from '../../utils/request'

export function fetchMiniProgramItems() {
    return postPublic('/content/public/mini-program/items', {})
}

export function fetchAnnouncements() {
    return postPublic('/content/public/announcements', {})
}

export function fetchAfterSaleTemplate(spuId) {
    return postPublic('/content/public/aftersale-template/get', { spuId })
}

export function fetchStaticPage(pageKey) {
    return postPublic('/content/public/page/get', { pageKey })
}
