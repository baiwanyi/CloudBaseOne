/**
 * 轻量三级预缓存引擎：内存 L1 + Storage L2 + 文件 L3，仅缓存静态配置与白名单图片。
 * 复用约定：读取借鉴 syncFn 模型，淘汰与过期借鉴 maxEntries/maxAgeSeconds/LRU 与 StaleWhileRevalidate。
 * 关键约束：价格/库存/订单/支付/身份令牌一律 NetworkOnly；禁止 clearStorageSync；弱网与离线只读不写。
 */
import { reportSummary } from './monitor'
import { abortRequest, postPublic } from './request'

const INDEX_KEY = 'precacheIdx'
const SCHEMA = 'mp:v1'
const STORAGE_LIMIT = 2 * 1024 * 1024
const INDEX_LIMIT = 64 * 1024
const MAX_ENTRIES = 64
const IMAGE_MAX_ENTRIES = 60
const IMAGE_TTL = 604800
const PREFETCH_BATCH = 2
const PREFETCH_INTERVAL = 200

const STATIC_DOMAINS = new Set(['categories', 'banners', 'configs', 'homePageModules', 'staticPage', 'merchantProfile'])
const refreshTasks = new Map()

function smallHash(text) {
    let hash = 2166136261
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i)
        hash = Math.imul(hash, 16777619)
    }
    return (hash >>> 0).toString(36)
}

function readIndex() {
    const index = wx.getStorageSync(INDEX_KEY)
    if (index && typeof index === 'object' && index.items && index.images) return index
    return { items: {}, images: {} }
}

function setStorage(key, data) {
    wx.setStorage({ key, data, fail: () => {} })
}

function removeStorage(key) {
    wx.removeStorage({ key, fail: () => {} })
}

function writeIndex(index) {
    const serialized = JSON.stringify(index)
    if (serialized.length > INDEX_LIMIT) {
        const trimmed = { items: {}, images: index.images }
        const entries = Object.entries(index.items).sort((a, b) => (b[1].lastAccess || 0) - (a[1].lastAccess || 0))
        for (const [key, meta] of entries.slice(0, MAX_ENTRIES)) trimmed.items[key] = meta
        setStorage(INDEX_KEY, trimmed)
        return trimmed
    }
    setStorage(INDEX_KEY, index)
    return index
}

function appCache() {
    const app = getApp()
    if (!app.globalData.precache) app.globalData.precache = {}
    return app.globalData.precache
}

function scopes() {
    const app = getApp()
    const tenantScope = smallHash(app.globalData.sceneCode || 'default')
    const userScope = smallHash(app.globalData.customerId || app.globalData.uid || 'anon')
    return { tenantScope, userScope }
}

function fullKey(domain, key) {
    const { tenantScope, userScope } = scopes()
    return `${SCHEMA}:${tenantScope}:${userScope}:${domain}:${key}`
}

function readOnlyNetwork() {
    const network = wx.getNetworkType().networkType
    return network === 'none' || network === '2g' || network === '3g'
}

function isExpired(meta, now) {
    return typeof meta.expiresAt !== 'number' || meta.expiresAt <= now
}

function logCache(event, meta) {
    reportSummary(event, {
        keyHash: smallHash(meta.key || ''),
        layer: meta.layer,
        size: meta.size,
        ageMs: meta.ageMs,
        scene_code: getApp().globalData.sceneCode,
    })
}

function evictIfNeeded(index, incomingSize) {
    const info = wx.getStorageInfoSync()
    const overLimit = info.currentSize + incomingSize > STORAGE_LIMIT
    const entries = Object.entries(index.items)
    if (!overLimit && entries.length < MAX_ENTRIES) return index
    const ordered = entries.sort((a, b) => {
        const aExpired = isExpired(a[1], Date.now()) ? 0 : 1
        const bExpired = isExpired(b[1], Date.now()) ? 0 : 1
        return aExpired - bExpired || (a[1].lastAccess || 0) - (b[1].lastAccess || 0)
    })
    const removeCount = overLimit ? Math.max(1, Math.ceil(entries.length / 3)) : entries.length - MAX_ENTRIES + 1
    for (const [key, meta] of ordered.slice(0, removeCount)) {
        delete index.items[key]
        removeStorage(key)
        delete appCache()[key]
        logCache('cache_evict', meta)
    }
    return index
}

function writeCache(key, domain, value, ttl, version) {
    if (readOnlyNetwork()) return
    const now = Date.now()
    const index = readIndex()
    const meta = {
        key,
        domain,
        version: version || '',
        size: JSON.stringify(value).length,
        createdAt: now,
        expiresAt: now + ttl * 1000,
        lastAccess: now,
        hitCount: 0,
        layer: 'L2',
    }
    try {
        evictIfNeeded(index, meta.size)
        wx.setStorageSync(key, value)
        index.items[key] = meta
        writeIndex(index)
        appCache()[key] = value
        logCache('cache_write', meta)
    } catch {
        appCache()[key] = value
        meta.layer = 'L1'
        logCache('cache_quota_exceeded', meta)
    }
}

function refreshBackground(key, domain, syncFn, ttl, version) {
    if (refreshTasks.has(key)) return refreshTasks.get(key)
    const task = Promise.resolve()
        .then(syncFn)
        .then((value) => {
            if (value !== null && value !== undefined) writeCache(key, domain, value, ttl, version)
            return value
        })
        .finally(() => refreshTasks.delete(key))
    refreshTasks.set(key, task)
    return task
}

export async function load({ domain, key, syncFn, ttl = 300, version = '' }) {
    if (!STATIC_DOMAINS.has(domain)) return syncFn()
    const target = fullKey(domain, key)
    const now = Date.now()
    const index = readIndex()
    const meta = index.items[target]
    let value = appCache()[target]
    if (value === undefined) value = wx.getStorageSync(target)
    if (value !== '' && value !== undefined && value !== null && meta) {
        if (!isExpired(meta, now)) {
            meta.lastAccess = now
            meta.hitCount = (meta.hitCount || 0) + 1
            meta.ageMs = now - meta.createdAt
            meta.layer = appCache()[target] !== undefined ? 'L1' : 'L2'
            index.items[target] = meta
            writeIndex(index)
            logCache('cache_hit', meta)
            return value
        }
        if (meta.version !== version && version) void refreshBackground(target, domain, syncFn, ttl, version)
        else logCache('cache_stale_serve', { ...meta, ageMs: now - meta.createdAt })
        return value
    }
    logCache('cache_miss', { key, layer: 'L2' })
    const fresh = await syncFn()
    if (fresh !== null && fresh !== undefined) writeCache(target, domain, fresh, ttl, version)
    return fresh
}

export function invalidateNamespace(scope) {
    const prefix = `${SCHEMA}:${smallHash(scope)}:`
    const index = readIndex()
    for (const [key, meta] of Object.entries(index.items)) {
        if (!key.startsWith(prefix)) continue
        removeStorage(key)
        delete appCache()[key]
        delete index.items[key]
        logCache('cache_invalidate', meta)
    }
    writeIndex(index)
}

export function syncVersions(versions) {
    const index = readIndex()
    for (const [key, version] of Object.entries(versions || {})) {
        const meta = index.items[key]
        if (meta && meta.version !== version) {
            meta.stale = true
            index.items[key] = meta
        }
    }
    writeIndex(index)
}

export async function prefetch(items) {
    if (readOnlyNetwork()) return
    const queue = items.filter((item) => STATIC_DOMAINS.has(item.domain))
    for (let offset = 0; offset < queue.length; offset += PREFETCH_BATCH) {
        const batch = queue.slice(offset, offset + PREFETCH_BATCH)
        await Promise.all(batch.map(async (item) => {
            const requestId = `prefetch:${item.key}`
            try {
                const value = await postPublic(item.path, item.data || {}, { requestId })
                writeCache(fullKey(item.domain, item.key), item.domain, value, item.ttl || 300, item.version)
            } catch {
                abortRequest(requestId)
            }
        }))
        if (offset + PREFETCH_BATCH < queue.length) {
            await new Promise((resolve) => setTimeout(resolve, PREFETCH_INTERVAL))
        }
    }
}

export async function cacheImage(url) {
    if (readOnlyNetwork()) return ''
    const index = readIndex()
    const uri = smallHash(url)
    const existing = index.images[uri]
    if (existing && existing.expiresAt > Date.now()) return existing.path
    const info = await new Promise((resolve, reject) => {
        wx.getImageInfo({ src: url, success: resolve, fail: reject })
    })
    const saved = await new Promise((resolve, reject) => {
        wx.saveFile({ tempFilePath: info.path, success: resolve, fail: reject })
    })
    const images = Object.entries(index.images).sort((a, b) => (a[1].lastAccess || 0) - (b[1].lastAccess || 0))
    for (const [oldUri, meta] of images.slice(0, Math.max(0, images.length - IMAGE_MAX_ENTRIES + 1))) {
        wx.getFileSystemManager().unlink({ filePath: meta.path, fail: () => {} })
        delete index.images[oldUri]
    }
    index.images[uri] = { path: saved.savedFilePath, expiresAt: Date.now() + IMAGE_TTL * 1000, lastAccess: Date.now() }
    writeIndex(index)
    return saved.savedFilePath
}
