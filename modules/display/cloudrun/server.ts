/**
 * 外向屏常驻 WebSocket 服务：监听平台注入的 PORT，维护门店房间状态缓存并按 version 补发状态。
 * 复用约定：状态由服务端写入、外向屏 H5 只渲染；匿名令牌与内部推送密钥均来自环境变量，不硬编码。
 * 关键约束：消息仅含三态、版本、整数分金额与动态二维码地址白名单字段，禁止携带 openid、手机号等敏感信息。
 */
import { timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import { CloudBaseApp, RdbService } from 'cloudsdkone'
import { WebSocketServer, WebSocket } from 'ws'
import type { DisplayPublicPlaylist } from '../../../cloudfunctions/display/display.contracts'

export type DisplayStatus = 'IDLE' | 'ORDERING' | 'PAYING'

export interface DisplayState {
    status: DisplayStatus
    amountCents: number
    orderNo: string | null
    qrUrl: string | null
    updatedAt: string
}

export interface RoomState extends DisplayState {
    version: number
}

const ALLOWED_STATUSES: readonly DisplayStatus[] = ['IDLE', 'ORDERING', 'PAYING']

/** 构造房间键：tenantId 与 storeId 均由服务端会话或绑定关系推导 */
export function roomKey(tenantId: number, storeId: number): string {
    return `${tenantId}:${storeId}`
}

/** 白名单过滤状态消息，杜绝 openid/手机号等敏感字段外泄 */
export function sanitizeState(raw: Record<string, unknown>, version: number): RoomState | null {
    const status = raw['status']
    const amountCents = raw['amountCents']
    if (typeof status !== 'string' || !ALLOWED_STATUSES.includes(status as DisplayStatus)) return null
    if (typeof amountCents !== 'number' || !Number.isSafeInteger(amountCents) || amountCents < 0) return null
    const orderNo = typeof raw['orderNo'] === 'string' ? raw['orderNo'].slice(0, 64) : null
    const qrUrl = typeof raw['qrUrl'] === 'string' ? raw['qrUrl'].slice(0, 512) : null
    return {
        version,
        status: status as DisplayStatus,
        amountCents,
        orderNo,
        qrUrl,
        updatedAt: typeof raw['updatedAt'] === 'string' ? raw['updatedAt'] : new Date().toISOString(),
    }
}

/** 断线重连按 version 补最新状态：客户端版本落后时才推送 */
export function shouldPushState(clientVersion: number, currentVersion: number): boolean {
    return clientVersion < currentVersion
}

/** 常量时间比对匿名令牌 */
export function isTokenAllowed(expected: string | undefined, provided: string | null): boolean {
    if (expected === undefined || expected.length === 0 || provided === null || provided.length === 0) return false
    const actual = Buffer.from(provided, 'utf8')
    const target = Buffer.from(expected, 'utf8')
    return actual.length === target.length && timingSafeEqual(actual, target)
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
        const chunks: Buffer[] = []
        req.on('data', (chunk: Buffer) => chunks.push(chunk))
        req.on('end', () => {
            try {
                const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
                resolve(typeof parsed === 'object' && parsed !== null ? parsed as Record<string, unknown> : {})
            } catch {
                reject(new Error('请求体不是合法 JSON'))
            }
        })
        req.on('error', reject)
    })
}

/** 按租户与门店读取闲时轮播白名单配置 */
export type PlaylistProvider = (tenantId: number, storeId: number) => Promise<DisplayPublicPlaylist | null>

export interface DisplayServerOptions {
    readonly port: number
    readonly internalKey: string | null
    readonly tokens: Readonly<Record<string, string>>
    readonly playlistProvider: PlaylistProvider
}

/** 创建外向屏 HTTP + WebSocket 服务 */
export function createDisplayServer(options: DisplayServerOptions): Server {
    const rooms = new Map<string, RoomState>()
    const clients = new Map<string, Set<WebSocket>>()
    const server = createServer((req, res) => {
        if (req.method === 'GET' && req.url === '/health') {
            res.writeHead(200, { 'content-type': 'application/json' })
            res.end(JSON.stringify({ ok: true, rooms: rooms.size }))
            return
        }
        if (req.method === 'POST' && req.url === '/state') {
            const auth = req.headers['authorization'] ?? ''
            const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
            if (
                options.internalKey === null ||
                options.internalKey.length < 32 ||
                !isTokenAllowed(options.internalKey, token)
            ) {
                res.writeHead(401, { 'content-type': 'application/json' })
                res.end(JSON.stringify({ ok: false, code: 'AUTH_INVALID' }))
                return
            }
            void readJsonBody(req)
                .then((body) => {
                    const tenantId = Number(body['tenantId'])
                    const storeId = Number(body['storeId'])
                    const key = roomKey(tenantId, storeId)
                    const previous = rooms.get(key)?.version ?? 0
                    const state = sanitizeState(body, previous + 1)
                    if (!Number.isSafeInteger(tenantId) || tenantId <= 0 || !Number.isSafeInteger(storeId) || storeId <= 0 || state === null) {
                        res.writeHead(400, { 'content-type': 'application/json' })
                        res.end(JSON.stringify({ ok: false, code: 'VALIDATION' }))
                        return
                    }
                    rooms.set(key, state)
                    const payload = JSON.stringify({ type: 'STATE', ...state })
                    for (const socket of clients.get(key) ?? []) {
                        if (socket.readyState === WebSocket.OPEN) socket.send(payload)
                    }
                    res.writeHead(200, { 'content-type': 'application/json' })
                    res.end(JSON.stringify({ ok: true, result: state }))
                })
                .catch(() => {
                    res.writeHead(400, { 'content-type': 'application/json' })
                    res.end(JSON.stringify({ ok: false, code: 'VALIDATION' }))
                })
            return
        }
        res.writeHead(404, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ ok: false, code: 'NOT_FOUND' }))
    })

    const wss = new WebSocketServer({ noServer: true })
    server.on('upgrade', (req, socket, head) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        if (url.pathname !== '/ws') {
            socket.destroy()
            return
        }
        const storeId = Number(url.searchParams.get('storeId'))
        const token = url.searchParams.get('token')
        const expected = options.tokens[String(storeId)]
        if (!Number.isSafeInteger(storeId) || storeId <= 0 || !isTokenAllowed(expected, token)) {
            socket.destroy()
            return
        }
        const tenantId = Number(url.searchParams.get('tenantId') ?? '1')
        const version = Number(url.searchParams.get('version') ?? '0')
        const key = roomKey(tenantId, storeId)
        wss.handleUpgrade(req, socket, head, (ws) => {
            wss.emit('connection', ws, req)
            if (!clients.has(key)) clients.set(key, new Set())
            clients.get(key)?.add(ws)
            const current = rooms.get(key)
            if (current !== undefined && shouldPushState(version, current.version)) {
                ws.send(JSON.stringify({ type: 'STATE', ...current }))
            }
            void options.playlistProvider(tenantId, storeId)
                .then((playlist) => {
                    if (playlist !== null && ws.readyState === WebSocket.OPEN) {
                        ws.send(JSON.stringify({ type: 'PLAYLIST', ...playlist }))
                    }
                })
                .catch(() => {
                    console.info(JSON.stringify({ '[DisplayWS]': 'playlist_unavailable', tenantId, storeId }))
                })
            ws.on('close', () => clients.get(key)?.delete(ws))
        })
    })
    return server
}

/** 通过 CloudBase RDB GATEWAY 读取轮播配置；缺少凭据时返回空配置，不阻断状态服务 */
function createPlaylistProvider(): PlaylistProvider {
    const envId = process.env['CLOUDBASE_ENV_ID']
    const accessKey = process.env['CLOUDBASE_APIKEY']
    if (envId === undefined || envId.length === 0 || accessKey === undefined || accessKey.length === 0) {
        return async () => null
    }
    const region = process.env['CLOUDBASE_REGION']
    const app = CloudBaseApp.getInstance({
        env: envId,
        ...(region === undefined || region.length === 0 ? {} : { region }),
        accessKey,
        endPointMode: 'GATEWAY',
    })
    const rdb = new RdbService(app)
    return async (tenantId, storeId) => {
        const response = await rdb.rpc<DisplayPublicPlaylist | null>('display_playlist_public_get', {
            p_tenant_id: tenantId,
            p_store_id: storeId,
        })
        if (response.error !== null) throw new Error(response.error.message)
        return response.data
    }
}

const port = Number(process.env['PORT'] ?? '0')
if (port > 0) {
    const tokens: Record<string, string> = {}
    try {
        const raw = process.env['DISPLAY_ANON_TOKENS'] ?? '{}'
        const parsed = JSON.parse(raw) as Record<string, unknown>
        for (const [key, value] of Object.entries(parsed)) {
            if (typeof value === 'string' && value.length > 0) tokens[key] = value
        }
    } catch {
        throw new Error('DISPLAY_ANON_TOKENS 不是合法 JSON')
    }
    createDisplayServer({
        port,
        internalKey: process.env['DISPLAY_INTERNAL_KEY'] ?? null,
        tokens,
        playlistProvider: createPlaylistProvider(),
    }).listen(port, () => {
        console.info(JSON.stringify({ '[DisplayWS]': 'listening', port }))
    })
}
