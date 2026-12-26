/**
 * 物流凭证加密：使用 AES-256-GCM 对账号原始凭证加密后存储。
 * 复用约定：密钥由云函数环境服务 API Key 经 SHA-256 派生，仅同环境可解；密文格式 v1:iv:tag:cipher。
 * 关键约束：明文只存在内存，不写入日志或响应；解密函数与加密配对用于 Provider 调用。
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'

function deriveKey(secret: string): Buffer {
    return createHash('sha256').update(`logistics:${secret}`).digest()
}

export function encryptCredential(secret: string, plain: string): string {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', deriveKey(secret), iv)
    const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
    const tag = cipher.getAuthTag()
    return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`
}

export function decryptCredential(secret: string, payload: string): string {
    const parts = payload.split(':')
    if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('凭证密文格式不正确')
    const iv = Buffer.from(parts[1] ?? '', 'base64')
    const tag = Buffer.from(parts[2] ?? '', 'base64')
    const data = Buffer.from(parts[3] ?? '', 'base64')
    const decipher = createDecipheriv('aes-256-gcm', deriveKey(secret), iv)
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8')
}
