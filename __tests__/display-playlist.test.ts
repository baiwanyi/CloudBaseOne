/**
 * 外向屏闲时轮播测试：校验配置表 RLS、RPC 白名单、菜单归属、云函数路由与视频上传魔数。
 * 复用约定：读取实际源码与 SQL 做静态断言，并直接调用媒体特征纯函数，不连接数据库与云存储。
 * 关键约束：公开 RPC 仅暴露媒体 URL/MIME/顺序；管理端点受内容权限守卫保护；视频上传须匹配真实魔数。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ALLOWED_MEDIA_EXTENSIONS, ALLOWED_MEDIA_MIMES } from '@packages/contracts'
import { detectMediaMimeFromMagic, isValidMediaTail } from '@packages/shared-utils/media-verify'
import { DisplayAdminEndpoint } from '../cloudfunctions/display/display.contracts'
import { DISPLAY_PATHS } from '../cloudfunctions/display/routes'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('外向屏轮播数据库', () => {
    it('schema 与迁移逐字一致，两张表均启用 FORCE RLS 与 tenant_isolation 策略', () => {
        const schema = read('modules/display/database/schema/0094_display_playlist.sql')
        expect(schema).toBe(read('modules/display/database/migrations/0145_display_playlist.sql'))
        expect(schema).toContain('CREATE TABLE IF NOT EXISTS cbos.display_playlist (')
        expect(schema).toContain('CREATE TABLE IF NOT EXISTS cbos.display_playlist_item (')
        for (const table of ['cbos.display_playlist', 'cbos.display_playlist_item']) {
            expect(schema).toContain(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`)
            expect(schema).toContain(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`)
            expect(schema).toContain(`CREATE POLICY tenant_isolation ON ${table}`)
        }
    })

    it('公开 RPC 仅返回媒体白名单字段，并撤销 PUBLIC 执行权限', () => {
        const sql = read('modules/display/database/schema/0094_display_playlist.sql')
        const publicFn = sql.slice(sql.indexOf('FUNCTION public.display_playlist_public_get'))
        expect(publicFn).toContain("'url', f.file_url")
        expect(publicFn).toContain("'mimeType', f.mime_type")
        expect(publicFn).toContain("'sortOrder', i.sort_order")
        expect(publicFn).not.toContain('uploader_id')
        expect(publicFn).not.toContain('storage_path')
        for (const fn of [
            'display_playlist_admin_get',
            'display_playlist_admin_list',
            'display_playlist_save',
            'display_playlist_delete',
            'display_playlist_public_get',
        ]) {
            expect(sql).toContain(`REVOKE ALL ON FUNCTION public.${fn}`)
            expect(sql).toContain(`GRANT EXECUTE ON FUNCTION public.${fn}`)
        }
    })

    it('菜单种子归入内容管理分组并受 content:read 保护', () => {
        const seed = read('modules/display/database/seeds/0015_display_ads_menu_seed.sql')
        expect(seed).toContain("'/content/display/ads'")
        expect(seed).toContain("'permission', 'content:read'")
        expect(seed).toContain("'groupKey', 'content'")
        expect(seed).toContain("'groupTitle', '内容管理'")
    })
})

describe('外向屏轮播云函数与页面', () => {
    it('云函数仅保留管理端点，播放端由常驻服务单条 WebSocket 承载', () => {
        expect(DisplayAdminEndpoint.LIST).toBe('/display' + DISPLAY_PATHS.adminList)
        expect(DisplayAdminEndpoint.SAVE).toBe('/display' + DISPLAY_PATHS.adminSave)
        expect(DisplayAdminEndpoint.DELETE).toBe('/display' + DISPLAY_PATHS.adminDelete)
        const routes = read('cloudfunctions/display/routes.ts')
        expect(routes).toContain('PermissionCode.CONTENT_READ')
        expect(routes).toContain('PermissionCode.CONTENT_UPDATE')
        expect(routes).not.toContain('publicPlaylist')
        expect(routes).toContain('fileIds: z.array(z.number().int().positive()).max(50)')
        const server = read('modules/display/cloudrun/server.ts')
        expect(server).toContain("type: 'PLAYLIST'")
        expect(server).toContain('display_playlist_public_get')
        expect(server).toContain("type: 'STATE'")
        const offline = read('cloudfunctions/service/routes/offline.ts')
        expect(offline).toContain('forwardDisplayState')
        expect(offline).toContain('/state')
        expect(offline).toContain('AbortSignal.timeout(5000)')
    })

    it('管理页注册在内容管理路由下并支持顺序、随机、切换效果与间隔配置', () => {
        const moduleSource = read('modules/display/ws/module.ts')
        expect(moduleSource).toContain("'/content/display/ads'")
        expect(moduleSource).toContain('DisplayAdsPage')
        const page = read('modules/display/ws/views/DisplayAdsPage.tsx')
        expect(page).toContain('MediaPickerDialog')
        expect(page).toContain('RANDOM')
        expect(page).toContain('FADE')
        expect(page).toContain('SLIDE')
        expect(page).toContain('intervalSeconds')
        expect(page).toContain('handleMove')
    })

    it('播放端单条连接解析 STATE 与 PLAYLIST，按 IDLE 轮播并在支付态暂停', () => {
        const page = read('modules/display/ws/WsPage.tsx')
        expect(page).toContain('parseDisplayPlaylist')
        expect(page).toContain('parseDisplayState')
        expect(page).not.toContain('useDisplayPlaylist')
        expect(page).toContain("state.status === 'IDLE'")
        expect(page).toContain('animate-in fade-in')
        expect(page).toContain('animate-in slide-in-from-right')
        expect(page).toContain('<video src={activeItem.url} autoPlay muted loop playsInline')
        expect(page).toContain('Math.random()')
        expect(page).toContain('intervalSeconds')
    })
})

describe('视频上传魔数与白名单', () => {
    it('识别 MP4、WebM、Ogg Theora 与图片魔数，拒绝伪造内容', () => {
        const mp4 = new Uint8Array(32)
        mp4.set([0x66, 0x74, 0x79, 0x70], 4)
        const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81])
        const ogg = new Uint8Array(32)
        ogg.set([0x4f, 0x67, 0x67, 0x53], 0)
        ogg.set([0x74, 0x68, 0x65, 0x6f, 0x72, 0x61], 8)
        const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
        expect(detectMediaMimeFromMagic(mp4)).toBe('video/mp4')
        expect(detectMediaMimeFromMagic(webm)).toBe('video/webm')
        expect(detectMediaMimeFromMagic(ogg)).toBe('video/ogg')
        expect(detectMediaMimeFromMagic(png)).toBe('image/png')
        expect(detectMediaMimeFromMagic(new Uint8Array(32))).toBeNull()
        expect(isValidMediaTail('video/mp4', new Uint8Array(8))).toBe(true)
        expect(isValidMediaTail('image/png', new Uint8Array(8))).toBe(false)
        expect(ALLOWED_MEDIA_MIMES).toContain('video/mp4')
        expect(ALLOWED_MEDIA_EXTENSIONS).toContain('ogg')
    })
})
