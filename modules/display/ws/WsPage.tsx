/**
 * 顾客外向屏页面：挂在主应用站点 /ws/:storeId，单条 WebSocket 同时接收状态与闲时轮播配置。
 * 复用约定：常驻服务连接建立时下发 STATE 与 PLAYLIST，状态消息按 version 补发；轮播由内容管理配置。
 * 关键约束：匿名访问不经过后台登录布局；wsHost 限 CloudBase 域名白名单，消息不含敏感字段。
 */
'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams, useSearchParams } from 'react-router'
import { ALLOWED_MEDIA_MIMES } from '@packages/contracts'
import type { DisplayPublicItem, DisplayPublicPlaylist, DisplayTransition } from '../../../cloudfunctions/display/display.contracts'
import type { ReactElement } from 'react'

interface DisplayState {
    readonly type: 'STATE'
    readonly version: number
    readonly status: 'IDLE' | 'ORDERING' | 'PAYING'
    readonly amountCents: number
    readonly orderNo: string | null
    readonly qrUrl: string | null
}

const ALLOWED_WS_HOST_SUFFIXES: readonly string[] = [
    '.service.tcloudbase.com',
    '.app.tcloudbase.com',
    '.tcloudbaseapp.com',
]

/** 校验 WebSocket 主机是否属于本站或 CloudBase 域名白名单 */
function isAllowedWsHost(host: string): boolean {
    const normalized = host.toLowerCase()
    return normalized === window.location.host ||
        ALLOWED_WS_HOST_SUFFIXES.some((suffix) => normalized.endsWith(suffix))
}

/** 按服务端状态推导外向屏主标题 */
function resolveTitle(state: DisplayState | null): string {
    if (state?.status === 'ORDERING') return '订单确认'
    if (state?.status === 'PAYING') return '请扫码支付'
    return '欢迎光临'
}

/** 按状态与连接情况推导底部提示文案 */
function resolveStatusText(state: DisplayState | null, statusText: string, isInvalidParams: boolean): string {
    if (isInvalidParams) return '缺少匿名绑定参数或主机不合法'
    if (state !== null) return `状态 ${state.status} · 版本 ${state.version}`
    return statusText
}

/** 按轮播配置推导切换动画样式 */
function resolveTransitionClass(transition: DisplayTransition | undefined): string {
    if (transition === 'FADE') return 'animate-in fade-in duration-500'
    if (transition === 'SLIDE') return 'animate-in slide-in-from-right duration-500'
    return ''
}

/** 解析并白名单校验服务端推送的三态消息 */
function parseDisplayState(raw: unknown): DisplayState | null {
    if (typeof raw !== 'object' || raw === null || !('type' in raw) || raw.type !== 'STATE') return null
    if (!('version' in raw) || typeof raw.version !== 'number') return null
    if (!('status' in raw) ||
        (raw.status !== 'IDLE' && raw.status !== 'ORDERING' && raw.status !== 'PAYING')) return null
    if (!('amountCents' in raw) || typeof raw.amountCents !== 'number' ||
        !Number.isSafeInteger(raw.amountCents) || raw.amountCents < 0) return null
    const orderNo = 'orderNo' in raw && typeof raw.orderNo === 'string' ? raw.orderNo : null
    const qrUrl = 'qrUrl' in raw && typeof raw.qrUrl === 'string' ? raw.qrUrl : null
    return {
        type: 'STATE',
        version: raw.version,
        status: raw.status,
        amountCents: raw.amountCents,
        orderNo,
        qrUrl,
    }
}

/** 解析并白名单校验服务端推送的闲时轮播配置 */
function parseDisplayPlaylist(raw: unknown): DisplayPublicPlaylist | null {
    if (typeof raw !== 'object' || raw === null || !('type' in raw) || raw.type !== 'PLAYLIST') return null
    if (!('playMode' in raw) || (raw.playMode !== 'ORDER' && raw.playMode !== 'RANDOM')) return null
    if (!('transition' in raw) ||
        (raw.transition !== 'FADE' && raw.transition !== 'SLIDE' && raw.transition !== 'NONE')) return null
    if (!('intervalSeconds' in raw) || typeof raw.intervalSeconds !== 'number' ||
        !Number.isSafeInteger(raw.intervalSeconds) || raw.intervalSeconds < 1 || raw.intervalSeconds > 120) return null
    if (!('items' in raw) || !Array.isArray(raw.items)) return null
    const items: DisplayPublicItem[] = []
    for (const entry of raw.items) {
        const candidate: unknown = entry
        if (typeof candidate !== 'object' || candidate === null) continue
        if (!('url' in candidate) || typeof candidate.url !== 'string' || !/^https?:\/\//u.test(candidate.url)) continue
        if (!('mimeType' in candidate) || typeof candidate.mimeType !== 'string' ||
            !(ALLOWED_MEDIA_MIMES as readonly string[]).includes(candidate.mimeType)) continue
        if (!('sortOrder' in candidate) || typeof candidate.sortOrder !== 'number') continue
        items.push({ url: candidate.url, mimeType: candidate.mimeType, sortOrder: candidate.sortOrder })
    }
    return {
        playMode: raw.playMode,
        transition: raw.transition,
        intervalSeconds: raw.intervalSeconds,
        items,
    }
}

export default function WsPage(): ReactElement {
    const { storeId } = useParams<{ storeId: string }>()
    const [searchParams] = useSearchParams()
    const tenantId = searchParams.get('tenantId') || '1'
    const token = searchParams.get('token') || ''
    const wsHost = searchParams.get('wsHost') || window.location.host
    const versionRef = useRef(0)
    const [state, setState] = useState<DisplayState | null>(null)
    const [playlist, setPlaylist] = useState<DisplayPublicPlaylist | null>(null)
    const [statusText, setStatusText] = useState('连接中...')
    const [activeIndex, setActiveIndex] = useState(0)
    const isInvalidParams = !storeId || !token || !isAllowedWsHost(wsHost)
    const isIdle = state === null || state.status === 'IDLE'
    const items = playlist?.items ?? []
    const itemCount = items.length

    useEffect(() => {
        if (!isIdle || itemCount <= 1) return
        const seconds = playlist?.intervalSeconds ?? 8
        const timer = setInterval(() => {
            if (playlist?.playMode === 'RANDOM') {
                setActiveIndex((previous) => {
                    if (itemCount <= 1) return 0
                    let next = previous
                    while (next === previous) next = Math.floor(Math.random() * itemCount)
                    return next
                })
            } else {
                setActiveIndex((previous) => (previous + 1) % itemCount)
            }
        }, seconds * 1000)
        return (): void => clearInterval(timer)
    }, [isIdle, itemCount, playlist?.intervalSeconds, playlist?.playMode])

    useEffect(() => {
        if (isInvalidParams) return
        let socket: WebSocket | null = null
        let timer: ReturnType<typeof setTimeout> | undefined
        let isDisposed = false
        const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'

        const connect = (): void => {
            if (isDisposed) return
            socket = new WebSocket(
                `${protocol}//${wsHost}/ws?tenantId=${encodeURIComponent(tenantId)}` +
                `&storeId=${encodeURIComponent(storeId)}&token=${encodeURIComponent(token)}` +
                `&version=${versionRef.current}`,
            )
            socket.onmessage = (event: MessageEvent<string>): void => {
                const parsed: unknown = JSON.parse(event.data)
                const next = parseDisplayState(parsed)
                if (next !== null) {
                    versionRef.current = next.version
                    setState(next)
                    return
                }
                const nextPlaylist = parseDisplayPlaylist(parsed)
                if (nextPlaylist !== null) setPlaylist(nextPlaylist)
            }
            socket.onclose = (): void => {
                if (isDisposed) return
                setStatusText('连接断开，重连中...')
                timer = setTimeout(connect, 2000)
            }
            socket.onerror = (): void => socket?.close()
        }

        connect()
        return (): void => {
            isDisposed = true
            if (timer !== undefined) clearTimeout(timer)
            socket?.close()
        }
    }, [isInvalidParams, storeId, tenantId, token, wsHost])

    const amountText = state !== null && state.amountCents > 0
        ? `¥${(state.amountCents / 100).toFixed(2)}`
        : ''
    const isQrVisible = state?.status === 'PAYING' && state.qrUrl !== null
    const activeIndexDisplay = Math.min(activeIndex, Math.max(itemCount - 1, 0))
    const activeItem = isIdle ? items[activeIndexDisplay] : undefined

    if (activeItem !== undefined) {
        return (
            <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-slate-950">
                <div key={activeIndexDisplay} className={resolveTransitionClass(playlist?.transition)}>
                    {activeItem.mimeType.startsWith('video/') ? (
                        <video src={activeItem.url} autoPlay muted loop playsInline className="h-screen w-screen object-cover" />
                    ) : (
                        <img src={activeItem.url} alt="闲时轮播" className="h-screen w-screen object-cover" />
                    )}
                </div>
                <p className="absolute bottom-4 right-4 rounded bg-black/50 px-3 py-1 text-xs text-slate-200">
                    闲时轮播 · {activeIndexDisplay + 1}/{itemCount}
                </p>
            </main>
        )
    }

    return (
        <main className="flex min-h-screen flex-col items-center justify-center gap-4 bg-slate-900 text-center text-slate-50">
            <h1 className="m-0 text-5xl">{resolveTitle(state)}</h1>
            <p className="text-6xl font-bold text-sky-400">{amountText}</p>
            <p className="text-2xl text-slate-400">{state?.orderNo ? `订单 ${state.orderNo}` : ''}</p>
            {isQrVisible ? (
                <div className="rounded-2xl bg-white p-5">
                    <img className="block h-55 w-55" src={state.qrUrl ?? ''} alt="支付二维码" />
                </div>
            ) : null}
            <p className="text-2xl text-slate-400">{resolveStatusText(state, statusText, isInvalidParams)}</p>
        </main>
    )
}
