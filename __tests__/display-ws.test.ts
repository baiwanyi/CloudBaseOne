/**
 * 外向屏常驻服务与 H5 测试：校验三态白名单、按 version 补状态与匿名令牌校验。
 * 复用约定：纯函数静态断言与文件检查，不启动长连接。
 * 关键约束：推送消息禁止 openid/手机号等敏感字段；断线重连按 version 补最新状态。
 */
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isTokenAllowed, roomKey, sanitizeState, shouldPushState } from '../modules/display/cloudrun/server'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('外向屏 WebSocket 服务', () => {
    it('白名单剥离 openid、手机号与额外字段，仅保留三态与整数分金额', () => {
        const state = sanitizeState(
            {
                status: 'PAYING',
                amountCents: 1580,
                orderNo: 'O100',
                qrUrl: 'https://pay.example.com/qr/O100',
                openid: 'secret-openid',
                phone: '13800138000',
                receiverName: '张三',
            },
            7,
        )
        expect(state).toEqual({
            version: 7,
            status: 'PAYING',
            amountCents: 1580,
            orderNo: 'O100',
            qrUrl: 'https://pay.example.com/qr/O100',
            updatedAt: expect.any(String),
        })
        expect(JSON.stringify(state)).not.toContain('secret-openid')
        expect(JSON.stringify(state)).not.toContain('13800138000')
        expect(sanitizeState({ status: 'UNKNOWN', amountCents: 100 }, 1)).toBeNull()
        expect(sanitizeState({ status: 'IDLE', amountCents: -1 }, 1)).toBeNull()
    })

    it('按 version 补发最新状态，房间键与匿名令牌校验完整', () => {
        expect(shouldPushState(2, 5)).toBe(true)
        expect(shouldPushState(5, 5)).toBe(false)
        expect(shouldPushState(6, 5)).toBe(false)
        expect(roomKey(1, 42)).toBe('1:42')
        expect(isTokenAllowed('anon-token-123', 'anon-token-123')).toBe(true)
        expect(isTokenAllowed('anon-token-123', 'wrong-token-123')).toBe(false)
        expect(isTokenAllowed(undefined, 'anon-token-123')).toBe(false)
    })

    it('CloudRun 服务监听 PORT 并校验内部推送密钥', () => {
        const source = read('modules/display/cloudrun/server.ts')
        expect(source).toContain("process.env['PORT']")
        expect(source).toContain("process.env['DISPLAY_INTERNAL_KEY']")
        expect(source).toContain("process.env['DISPLAY_ANON_TOKENS']")
        expect(source).toContain("'/state'")
        expect(read('modules/display/cloudrun/package.json')).toContain('"ws": "8.23.4"')
    })
})

describe('外向屏站点页面', () => {
    it('通过匿名路由注册并仅渲染服务端状态、携带 version 重连', () => {
        for (const file of ['modules/display/ws/module.ts', 'modules/display/ws/WsPage.tsx', 'modules/display/ws/README.md']) {
            expect(existsSync(resolve(process.cwd(), file))).toBe(true)
        }
        const moduleSource = read('modules/display/ws/module.ts')
        expect(moduleSource).toContain("'/ws/:storeId'")
        expect(moduleSource).toContain('anonymousRoutes')
        const page = read('modules/display/ws/WsPage.tsx')
        expect(page).toContain('version=')
        expect(page).toContain('new WebSocket')
        expect(page).toContain("searchParams.get('token')")
        expect(page).toContain('parseDisplayState')
        expect(page).not.toContain('openid')
        expect(page).not.toContain('phone')
    })
})
