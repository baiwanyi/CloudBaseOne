/**
 * 离线收款凭证加密存储：以服务端下发的短期密钥做 XOR + Base64 混淆，限制单笔 ≤2 / 整体 ≤100。
 * 复用约定：密钥来自 /service/business/offline/health 的 credentialKey；无密钥时拒绝保存明文。
 * 关键约束：本地不存 openid 与手机号明文；加密凭证仅用于离线对账展示，恢复后随补录由服务端核验。
 */

const STORAGE_KEY = 'offlineEncryptedReceipts'
const MAX_PER_EVENT = 2
const MAX_TOTAL = 100

function encodeUtf8(text) {
    const bytes = []
    for (let index = 0; index < text.length; index += 1) {
        const char = text.charCodeAt(index)
        if (char < 0x80) {
            bytes.push(char)
        } else if (char < 0x800) {
            bytes.push(0xc0 | (char >> 6), 0x80 | (char & 0x3f))
        } else {
            bytes.push(0xe0 | (char >> 12), 0x80 | ((char >> 6) & 0x3f), 0x80 | (char & 0x3f))
        }
    }
    return new Uint8Array(bytes)
}

function decodeUtf8(bytes) {
    let text = ''
    let index = 0
    while (index < bytes.length) {
        const first = bytes[index]
        if (first < 0x80) {
            text += String.fromCharCode(first)
            index += 1
        } else if ((first & 0xe0) === 0xc0 && index + 1 < bytes.length) {
            text += String.fromCharCode(((first & 0x1f) << 6) | (bytes[index + 1] & 0x3f))
            index += 2
        } else if (index + 2 < bytes.length) {
            text += String.fromCharCode(
                ((first & 0x0f) << 12) | ((bytes[index + 1] & 0x3f) << 6) | (bytes[index + 2] & 0x3f),
            )
            index += 3
        } else {
            index += 1
        }
    }
    return text
}

function transform(text, key) {
    const bytes = encodeUtf8(text)
    const keyBytes = encodeUtf8(key)
    const out = new Uint8Array(bytes.length)
    for (let index = 0; index < bytes.length; index += 1) {
        out[index] = bytes[index] ^ keyBytes[index % keyBytes.length]
    }
    return out
}

export function encryptReceipt(text, key) {
    if (!key) throw new Error('离线凭证加密密钥未就绪')
    return wx.arrayBufferToBase64(transform(text, key).buffer)
}

export function decryptReceipt(cipher, key) {
    if (!key) throw new Error('离线凭证加密密钥未就绪')
    const bytes = new Uint8Array(wx.base64ToArrayBuffer(cipher))
    const keyBytes = encodeUtf8(key)
    const out = new Uint8Array(bytes.length)
    for (let index = 0; index < bytes.length; index += 1) {
        out[index] = bytes[index] ^ keyBytes[index % keyBytes.length]
    }
    return decodeUtf8(out)
}

export function saveOfflineReceipt(clientEventId, text, key) {
    if (!key) throw new Error('离线凭证加密密钥未就绪')
    const store = wx.getStorageSync(STORAGE_KEY) || {}
    const total = Object.values(store).reduce((sum, list) => sum + list.length, 0)
    if (total >= MAX_TOTAL) throw new Error(`离线凭证已达 ${MAX_TOTAL} 条上限`)
    const existing = Array.isArray(store[clientEventId]) ? store[clientEventId] : []
    if (existing.length >= MAX_PER_EVENT) throw new Error(`单笔凭证最多 ${MAX_PER_EVENT} 条`)
    store[clientEventId] = [...existing, encryptReceipt(String(text).slice(0, 500), key)]
    wx.setStorageSync(STORAGE_KEY, store)
    return store
}

export function loadOfflineReceipts(clientEventId, key) {
    const store = wx.getStorageSync(STORAGE_KEY) || {}
    const list = Array.isArray(store[clientEventId]) ? store[clientEventId] : []
    return list.map((cipher) => decryptReceipt(cipher, key))
}

export function clearOfflineReceipt(clientEventId) {
    const store = wx.getStorageSync(STORAGE_KEY) || {}
    delete store[clientEventId]
    wx.setStorageSync(STORAGE_KEY, store)
}
