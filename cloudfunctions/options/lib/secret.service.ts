/**
 * 配置加解密：复用 device-auth 的 AES-256-GCM 原语，密文格式 v1:iv:tag:data。
 * 复用约定：主密钥从本函数 config 读取（OPTIONS_ENCRYPTION_KEY 双槽），不另写 AES 实现。
 * 关键约束：加密失败（密钥不可用）上抛由入口归一；解密按密钥顺序尝试，全部失败视为密文损坏。
 */
import { decryptSecret, encryptSecret } from 'cloudfunctionone/device-auth/crypto'
import { getConfig } from './config'

export function encryptOption(plaintext: string): string {
    const keys = getConfig().encryptionKeys
    const primary = keys[0]
    if (primary === undefined) throw new Error('加密密钥不可用')
    return encryptSecret(plaintext, primary)
}

export function decryptOption(cipherText: string): string {
    return decryptSecret(cipherText, getConfig().encryptionKeys)
}

/** 脱敏展示：secret 值永不返回明文，只回固定掩码 */
export function maskSecret(): string {
    return '******'
}
