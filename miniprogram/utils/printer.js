/**
 * 终端实体打印：TCP 9100 小票与 BLE 杯贴分包按序写入，含每票初始化与退避重试。
 * 复用约定：内容由服务端 content_snapshot 提供，端侧只负责字节编码与设备写入。
 * 关键约束：TCP 仅连局域内网段且每票前置 ESC @ 重置，失败按 1s/2s/4s 指数退避加抖动重试 3 次；
 *           BLE 每包 20 字节按序串行写入，连接失败按 1s/2s/4s 退避重连最多 3 次。
 */

const BLE_CHUNK_SIZE = 20
const TCP_INIT = new Uint8Array([0x1b, 0x40])
const MAX_RETRY = 3
const BLE_STATES = ['IDLE', 'SCANNING', 'CONNECTING', 'SERVICES', 'WRITING', 'CLOSED']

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

function isLanAddress(address) {
    return /^(127|10)\./.test(address)
        || /^192\.168\./.test(address)
        || /^172\.(1[6-9]|2\d|3[01])\./.test(address)
}

function backoff(attempt) {
    return Math.min(4000, 1000 * 2 ** attempt) + Math.random() * 200
}

function wait(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms))
}

function tcpOnce(address, port, content) {
    return new Promise((resolve, reject) => {
        const socket = wx.createTCPSocket()
        const bytes = new Uint8Array(TCP_INIT.length + content.length)
        bytes.set(TCP_INIT, 0)
        bytes.set(content, TCP_INIT.length)
        socket.onConnect(() => {
            socket.write(bytes.buffer, (error) => {
                socket.close()
                if (error) reject(new Error(error.errMsg || 'TCP 写入失败'))
                else resolve()
            })
        })
        socket.onError((error) => {
            socket.close()
            reject(new Error(error.errMsg || 'TCP 连接失败'))
        })
        socket.connect({ address, port: Number(port) || 9100 })
    })
}

export function writeTcp9100(address, port, content, allowedPrefixes = []) {
    if (typeof wx.createTCPSocket !== 'function') {
        return Promise.reject(new Error('当前微信基础库不支持 TCP 打印，请升级微信'))
    }
    if (!isLanAddress(address)) {
        return Promise.reject(new Error('TCP 打印仅允许局域内网段设备'))
    }
    if (Array.isArray(allowedPrefixes) && allowedPrefixes.length > 0
        && !allowedPrefixes.some((prefix) => typeof prefix === 'string' && address.startsWith(prefix))) {
        return Promise.reject(new Error('TCP 打印设备不在本门店允许网段'))
    }
    const bytes = encodeUtf8(content)
    let pending = Promise.reject(new Error('TCP 打印失败'))
    for (let attempt = 0; attempt < MAX_RETRY; attempt++) {
        pending = pending.catch(async () => {
            if (attempt > 0) await wait(backoff(attempt - 1))
            return tcpOnce(address, port, bytes)
        })
    }
    return pending
}

export function writeBleChunks(deviceId, serviceId, characteristicId, content, chunkSize = BLE_CHUNK_SIZE) {
    const bytes = encodeUtf8(content)
    const size = Math.max(BLE_CHUNK_SIZE, Math.min(512, Math.floor(chunkSize) || BLE_CHUNK_SIZE))
    let chain = Promise.resolve()
    for (let offset = 0; offset < bytes.length; offset += size) {
        const chunk = bytes.slice(offset, offset + size)
        chain = chain.then(
            () =>
                new Promise((resolve, reject) => {
                    wx.writeBLECharacteristicValue({
                        deviceId,
                        serviceId,
                        characteristicId,
                        value: chunk.buffer,
                        success: resolve,
                        fail: (error) => reject(new Error(error.errMsg || 'BLE 分包写入失败')),
                    })
                }),
        )
    }
    return chain
}

function negotiateBleMtu(deviceId) {
    if (typeof wx.setBLEMTU !== 'function') return Promise.resolve(BLE_CHUNK_SIZE + 3)
    return new Promise((resolve) => {
        wx.setBLEMTU({
            deviceId,
            mtu: 512,
            success: (res) => resolve(Math.max(BLE_CHUNK_SIZE + 3, Number(res.mtu) || BLE_CHUNK_SIZE + 3)),
            fail: () => resolve(BLE_CHUNK_SIZE + 3),
        })
    })
}

/** BLE 连接状态机：连接→MTU 协商→按序分包写入→关闭，失败 1s/2s/4s 退避重连 */
export async function connectBleAndWrite(deviceId, serviceId, characteristicId, content) {
    let state = BLE_STATES[0]
    let lastError = null
    for (let attempt = 0; attempt < MAX_RETRY; attempt++) {
        try {
            state = 'CONNECTING'
            await new Promise((resolve, reject) => {
                wx.createBLEConnection({
                    deviceId,
                    success: resolve,
                    fail: (error) => reject(new Error(error.errMsg || 'BLE 连接失败')),
                })
            })
            state = 'SERVICES'
            const mtu = await negotiateBleMtu(deviceId)
            await writeBleChunks(deviceId, serviceId, characteristicId, content, mtu - 3)
            state = 'WRITING'
            return
        } catch (error) {
            lastError = error
            if (attempt + 1 < MAX_RETRY) await wait(backoff(attempt))
        } finally {
            if (state !== 'CLOSED') {
                state = 'CLOSED'
                wx.closeBLEConnection({ deviceId, fail: () => {} })
            }
        }
    }
    throw lastError ?? new Error('BLE 打印失败')
}
