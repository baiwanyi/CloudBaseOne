/**
 * 预缓存服务封装：首屏就绪后空闲分批预取静态配置，并按白名单读取缓存。
 * 复用约定：复用 utils/precache 的三级存储与 services/content、services/mall 的公开端点。
 * 关键约束：不预取价格、库存、订单与身份数据；弱网与离线只读，用户交互请求可取消在途预取。
 */
import { load, prefetch } from '../../utils/precache'
import { fetchMiniProgramItems, fetchAnnouncements } from '../content'
import { fetchCategory } from '../mall'

export function warmupStatic() {
    return prefetch([
        { domain: 'banners', key: 'homeItems', path: '/content/public/mini-program/items', data: {} },
        { domain: 'configs', key: 'announcements', path: '/content/public/announcements', data: {} },
        { domain: 'categories', key: 'tree', path: '/product/public/mall/category', data: { page: 1, pageSize: 20 } },
    ])
}

export function loadStatic(domain, key, syncFn, ttl = 300, version = '') {
    return load({ domain, key, syncFn, ttl, version })
}

export function loadHomeItems(version = '') {
    return loadStatic('banners', 'homeItems', fetchMiniProgramItems, 300, version)
}

export function loadAnnouncements(version = '') {
    return loadStatic('configs', 'announcements', fetchAnnouncements, 300, version)
}

export function loadCategories(version = '') {
    return loadStatic('categories', 'tree', () => fetchCategory({ page: 1, pageSize: 20 }), 300, version)
}
