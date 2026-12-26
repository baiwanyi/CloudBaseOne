/**
 * 快照文件加密：AES-256-GCM 加解密，密钥由环境变量 OPS_SNAPSHOT_KEY 经 SHA-256 派生。
 * 复用约定：system 云函数创建快照写对象前加密；后续恢复/下载在受控服务端解密，本模块不落盘明文。
 * 关键约束：随机 12 字节 IV，密文格式为 [IV|AuthTag|CipherText]；密钥缺失或过短由服务层拒绝创建。
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

export const SNAPSHOT_SECRET_MIN_LENGTH = 16
const IV_LENGTH = 12
const TAG_LENGTH = 16

function deriveKey(secret: string): Buffer {
    return createHash('sha256').update(secret, 'utf8').digest()
}

export function encryptSnapshot(plain: string, secret: string): Uint8Array {
    const iv = randomBytes(IV_LENGTH)
    const cipher = createCipheriv('aes-256-gcm', deriveKey(secret), iv)
    const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
    return new Uint8Array(Buffer.concat([iv, cipher.getAuthTag(), ciphertext]))
}

export function decryptSnapshot(payload: Uint8Array, secret: string): string {
    if (payload.length <= IV_LENGTH + TAG_LENGTH) throw new Error('快照密文长度不合法')
    const buffer = Buffer.from(payload)
    const iv = buffer.subarray(0, IV_LENGTH)
    const tag = buffer.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH)
    const ciphertext = buffer.subarray(IV_LENGTH + TAG_LENGTH)
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(secret), iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}
