/**
 * 文件模块页面注册测试：校验模块声明、约定式页面元数据、菜单种子、服务端点与上传链接工具。
 * 复用约定：读取模块文件与 SQL 做静态断言，链接工具直接调用纯函数验证环境变量与路径约束。
 * 关键约束：页面权限码为 file:manage 且分组为 file；未配置域名或路径越界时拒绝生成链接。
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

    it('模块声明分组 file 且页面元数据归属该分组并受 file:manage 保护', () => {
        const moduleSource = read('modules/file/module.ts')
        expect(moduleSource).toContain("name: 'file'")
        expect(moduleSource).toContain("group: { key: 'file', title: '文件', order: 55 }")
        const meta = read('modules/file/pages/files/Files.page.ts')
        expect(meta).toContain("group: 'file'")
        expect(meta).toContain('FilePermission.MANAGE')
        expect(meta).toContain('isMenu: true')
    })

    it('菜单种子包含文件管理路径、file:manage 与已映射图标', () => {
        const seed = read('modules/file/database/seeds/0012_file_menu_seed.sql')
        expect(seed).toContain("'/file/files'")
        expect(seed).toContain("'permission', 'file:manage'")
        expect(seed).toContain("'groupKey', 'file'")
        expect(seed).toContain("'groupTitle', '文件'")
        expect(seed).toContain("'icon', 'File'")
        expect(seed).toContain("'groupOrder', '55'")
    })

    it('服务层覆盖文件七个端点路径', () => {
        const service = read('modules/file/services/file.service.ts')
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
        expect(getUploadFileUrl('uploads/1/01/aaa.png')).toBe('https://cdn.example.com/base/uploads/1/01/aaa.png')
        expect(() => getUploadFileUrl('uploads/2/01/aaa.png')).toThrow()
        expect(() => getUploadFileUrl('1/202612/aaa.png')).toThrow()
    })

    it('未配置 CDN 域名时不伪造上传文件链接', () => {
        vi.stubEnv('VITE_FILE_DOMAIN', '')
        expect(() => getUploadFileUrl('uploads/1/01/aaa.png')).toThrow('未配置 VITE_FILE_DOMAIN')
    })
})
