/**
 * 外向屏 H5：仅渲染服务端推送的三态状态与动态二维码，不自行推导金额或订单状态。
 * 复用约定：通过 WebSocket 连接 CloudRun 常驻服务，断线重连携带最新 version 补状态。
 * 关键约束：URL 仅含匿名 token、门店与版本标识，不传输 openid 或手机号。
 */

const params = new URLSearchParams(window.location.search)
const tenantId = params.get('tenantId') || '1'
const storeId = params.get('storeId') || ''
const token = params.get('token') || ''
const host = params.get('wsHost') || window.location.host
const title = document.getElementById('title')
const amount = document.getElementById('amount')
const order = document.getElementById('order')
const qrWrap = document.getElementById('qr-wrap')
const qr = document.getElementById('qr')
const status = document.getElementById('status')

let version = 0
let socket = null

function render(state) {
    version = state.version
    title.textContent = state.status === 'IDLE' ? '欢迎光临' : state.status === 'ORDERING' ? '订单确认' : '请扫码支付'
    amount.textContent = state.amountCents > 0 ? `¥${(state.amountCents / 100).toFixed(2)}` : ''
    order.textContent = state.orderNo ? `订单 ${state.orderNo}` : ''
    qrWrap.classList.toggle('hidden', !(state.status === 'PAYING' && state.qrUrl))
    if (state.qrUrl) qr.src = state.qrUrl
    status.textContent = `状态 ${state.status} · 版本 ${state.version}`
}

function connect() {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    socket = new WebSocket(`${protocol}//${host}/ws?tenantId=${tenantId}&storeId=${storeId}&token=${encodeURIComponent(token)}&version=${version}`)
    socket.onmessage = (event) => {
        const message = JSON.parse(event.data)
        if (message.type === 'STATE') render(message)
    }
    socket.onclose = () => {
        status.textContent = '连接断开，重连中...'
        window.setTimeout(connect, 2000)
    }
    socket.onerror = () => socket.close()
}

if (!storeId || !token) {
    status.textContent = '缺少匿名绑定参数'
} else {
    connect()
}
