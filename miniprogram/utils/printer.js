/**
 * 终端实体打印：TCP 9100 小票与 BLE 杯贴分包按序写入。
 * 复用约定：内容由服务端 content_snapshot 提供，端侧只负责字节编码与设备写入。
 * 关键约束：BLE 每包不超过 20 字节并按序串行写入；TCP 连接与写入失败必须抛出以便任务回执记录。
 */

const BLE_CHUNK_SIZE = 20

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

export function writeTcp9100(address, port, content) {
    return new Promise((resolve, reject) => {
        if (typeof wx.createTCPSocket !== 'function') {
            reject(new Error('当前微信基础库不支持 TCP 打印，请升级微信'))
            return
        }
        const socket = wx.createTCPSocket()
        const bytes = encodeUtf8(content)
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

export function writeBleChunks(deviceId, serviceId, characteristicId, content) {
    const bytes = encodeUtf8(content)
    let chain = Promise.resolve()
    for (let offset = 0; offset < bytes.length; offset += BLE_CHUNK_SIZE) {
        const chunk = bytes.slice(offset, offset + BLE_CHUNK_SIZE)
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
