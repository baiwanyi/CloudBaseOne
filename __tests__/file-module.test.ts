/**
 * 上传管理内置页测试：校验内置路由、菜单种子、服务端点与上传链接工具。
 * 复用约定：读取路由表、服务与 SQL 做静态断言，链接工具直接调用纯函数验证环境变量与路径约束。
 * 关键约束：页面权限码为 file:manage 且归属「内容管理」分组；未配置域名或路径越界时拒绝生成链接。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getUploadFileUrl } from '../apps/src/utils/media-url'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('文件模块声明与页面', () => {
    afterEach(() => {
        vi.unstubAllEnvs()
    })

    it('内置路由登记 /uploads 且受 file:manage 保护', () => {
        const router = read('apps/src/register/router.ts')
        expect(router).toContain("path: '/uploads'")
        expect(router).toContain('PermissionCode.FILE_MANAGE')
        expect(router).toContain("import('@apps/pages/Uploads/FilesPage')")
    })

    it('菜单种子包含文件管理路径、file:manage 与已映射图标', () => {
        const seed = read('packages/database/seeds/0012_file_menu_seed.sql')
        expect(seed).toContain("'/uploads'")
        expect(seed).toContain("'permission', 'file:manage'")
        expect(seed).toContain("'groupKey', 'content'")
        expect(seed).toContain("'groupTitle', '内容管理'")
        expect(seed).toContain("'icon', 'File'")
        expect(seed).toContain("'groupOrder', '30'")
        expect(seed).toContain("'order', '70'")
    })

    it('服务层覆盖文件七个端点路径', () => {
        const service = read('apps/src/pages/Uploads/services/file.service.ts')
        for (const path of [
            '/file/list',
            '/file/get',
            '/file/delete',
            '/file/record',
            '/file/upload-token',
            '/file/signed-url',
            '/file/usage',
        ]) {
            expect(service).toContain(`'${path}'`)
        }
    })

    it('上传文件链接按 CDN 域名拼装并限制当前租户前缀', () => {
        vi.stubEnv('VITE_FILE_DOMAIN', 'https://cdn.example.com/base/')
        vi.stubEnv('MEDIA_STORAGE_BUCKET', 'cbos')
        expect(getUploadFileUrl('uploads/1/01/aaa.png')).toBe(
            'https://cdn.example.com/base/cbos/uploads/1/01/aaa.png',
        )
        expect(() => getUploadFileUrl('uploads/2/01/aaa.png')).toThrow()
        expect(() => getUploadFileUrl('1/202612/aaa.png')).toThrow()
    })

    it('未配置 CDN 域名时不伪造上传文件链接', () => {
        vi.stubEnv('VITE_FILE_DOMAIN', '')
        expect(() => getUploadFileUrl('uploads/1/01/aaa.png')).toThrow('未配置 VITE_FILE_DOMAIN')
    })
})
