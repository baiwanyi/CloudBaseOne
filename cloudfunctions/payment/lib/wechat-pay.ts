/**
 * 微信支付 APIv3 签名、验签与资源解密：仅使用 Node 内置 crypto/https，零额外依赖。
 * 复用约定：参考 e:/Revisions/webianone/cloudbase/cloudfunctions/wxpay 的签名与验签流程；
 *           请求域名白名单防 SSRF，回调时间戳 5 分钟防重放。
 * 关键约束：所有凭证由调用方从 lib/config 注入，本模块不读取环境变量，不打印敏感头。
 */
import crypto from 'node:crypto'
import { request as httpsRequest } from 'node:https'

const ALLOWED_HOSTS = ['api.mch.weixin.qq.com'] as const
const TIMESTAMP_TOLERANCE_SEC = 300
const REQUEST_TIMEOUT_MS = 10000

/** JSAPI 小程序支付参数 */
export interface MiniProgramPayParams {
    appId: string
    timeStamp: string
    nonceStr: string
    package: string
    signType: 'RSA'
    paySign: string
}

/** 回调解密后的资源主体 */
export interface DecryptedResource {
    out_trade_no?: string
    transaction_id?: string
    refund_id?: string
    out_refund_no?: string
    amount?: { total?: number; payer_total?: number; refund?: number }
    [key: string]: unknown
}

/** 校验请求主机是否在白名单内，防止 SSRF */
export function assertAllowedHost(url: string): void {
    const parsed = new URL(url)
    if (!ALLOWED_HOSTS.includes(parsed.hostname as (typeof ALLOWED_HOSTS)[number])) {
        throw new Error('支付请求目标主机不在白名单')
    }
}

/** 构造 APIv3 Authorization 头 */
export function buildAuthorization(
    method: string,
    urlPath: string,
    body: string,
    mchId: string,
    serialNo: string,
    privateKeyPem: string,
): string {
    const timestamp = String(Math.floor(Date.now() / 1000))
    const nonce = crypto.randomBytes(16).toString('hex')
    const message = `${method}\n${urlPath}\n${timestamp}\n${nonce}\n${body}\n`
    const signature = crypto.createSign('RSA-SHA256').update(message).sign(privateKeyPem, 'base64')
    return `WECHATPAY2-SHA256-RSA2048 mchid="${mchId}",nonce_str="${nonce}",signature="${signature}",timestamp="${timestamp}",serial_no="${serialNo}"`
}

/** 生成小程序 wx.requestPayment 所需参数 */
export function buildMiniProgramPayParams(
    appId: string,
    prepayId: string,
    privateKeyPem: string,
): MiniProgramPayParams {
    const timeStamp = String(Math.floor(Date.now() / 1000))
    const nonceStr = crypto.randomBytes(16).toString('hex')
    const packageStr = `prepay_id=${prepayId}`
    const message = `${appId}\n${timeStamp}\n${nonceStr}\n${packageStr}\n`
    const paySign = crypto.createSign('RSA-SHA256').update(message).sign(privateKeyPem, 'base64')
    return { appId, timeStamp, nonceStr, package: packageStr, signType: 'RSA', paySign }
}

/** 验证回调签名（四头 + 5 分钟防重放） */
export function verifyNotifySignature(
    rawBody: string,
    headers: Readonly<Record<string, string>>,
    publicKeyPem: string,
): boolean {
    const timestamp = Number(headers['wechatpay-timestamp'])
    const nonce = headers['wechatpay-nonce']
    const signature = headers['wechatpay-signature']
    if (!Number.isFinite(timestamp) || !nonce || !signature) return false
    if (Math.abs(Math.floor(Date.now() / 1000) - timestamp) > TIMESTAMP_TOLERANCE_SEC) return false
    const message = `${timestamp}\n${nonce}\n${rawBody}\n`
    try {
        return crypto.createVerify('RSA-SHA256').update(message).verify(publicKeyPem, signature, 'base64')
    } catch {
        return false
    }
}

/** AES-256-GCM 解密回调 resource.ciphertext */
export function decryptResource(
    ciphertext: string,
    nonce: string,
    associatedData: string,
    apiV3Key: string,
): DecryptedResource {
    const key = crypto.createHash('sha256').update(apiV3Key).digest()
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(nonce, 'utf8'))
    decipher.setAAD(Buffer.from(associatedData, 'utf8'))
    const raw = Buffer.from(ciphertext, 'base64')
    if (raw.length <= 16) throw new Error('回调资源密文长度不合法')
    decipher.setAuthTag(raw.subarray(raw.length - 16))
    const encrypted = raw.subarray(0, raw.length - 16)
    const plain = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
    const parsed: unknown = JSON.parse(plain)
    if (typeof parsed !== 'object' || parsed === null) throw new Error('回调资源格式异常')
    return parsed as DecryptedResource
}

/** 向微信支付网关发起 JSON 请求，带超时与域名白名单 */
export async function httpsPostJson(
    url: string,
    body: string,
    authorization: string,
): Promise<Record<string, unknown>> {
    assertAllowedHost(url)
    const parsed = new URL(url)
    return await new Promise<Record<string, unknown>>((resolve, reject) => {
        const req = httpsRequest(
            {
                hostname: parsed.hostname,
                path: `${parsed.pathname}${parsed.search}`,
                method: 'POST',
                timeout: REQUEST_TIMEOUT_MS,
                headers: {
                    'Content-Type': 'application/json',
                    Authorization: authorization,
                    'Content-Length': Buffer.byteLength(body),
                },
            },
            (res) => {
                const chunks: Buffer[] = []
                res.on('data', (chunk: Buffer) => chunks.push(chunk))
                res.on('end', () => {
                    const text = Buffer.concat(chunks).toString('utf8')
                    if (res.statusCode === undefined || res.statusCode < 200 || res.statusCode >= 300) {
                        reject(new Error(`微信支付网关返回 ${String(res.statusCode)}`))
                        return
                    }
                    try {
                        const json: unknown = JSON.parse(text)
                        if (typeof json !== 'object' || json === null) throw new Error('响应格式异常')
                        resolve(json as Record<string, unknown>)
                    } catch {
                        reject(new Error('微信支付网关响应解析失败'))
                    }
                })
            },
        )
        req.on('timeout', () => req.destroy(new Error('微信支付请求超时')))
        req.on('error', reject)
        req.write(body)
        req.end()
    })
}

/** 向微信支付网关发起带签名的 GET 查询，带超时与域名白名单 */
export async function httpsGetJson(url: string, authorization: string): Promise<Record<string, unknown>> {
    assertAllowedHost(url)
    const parsed = new URL(url)
    return await new Promise<Record<string, unknown>>((resolve, reject) => {
        const req = httpsRequest(
            {
                hostname: parsed.hostname,
                path: `${parsed.pathname}${parsed.search}`,
                method: 'GET',
                timeout: REQUEST_TIMEOUT_MS,
                headers: { Authorization: authorization },
            },
            (res) => {
                const chunks: Buffer[] = []
                res.on('data', (chunk: Buffer) => chunks.push(chunk))
                res.on('end', () => {
                    const text = Buffer.concat(chunks).toString('utf8')
                    if (res.statusCode === undefined || res.statusCode < 200 || res.statusCode >= 300) {
                        reject(new Error(`微信支付查询返回 ${String(res.statusCode)}`))
                        return
                    }
                    try {
                        const json: unknown = JSON.parse(text)
                        if (typeof json !== 'object' || json === null) throw new Error('响应格式异常')
                        resolve(json as Record<string, unknown>)
                    } catch {
                        reject(new Error('微信支付查询响应解析失败'))
                    }
                })
            },
        )
        req.on('timeout', () => req.destroy(new Error('微信支付查询超时')))
        req.on('error', reject)
        req.end()
    })
}
