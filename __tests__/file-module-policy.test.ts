/**
 * 文件模块策略与扩展接入测试：覆盖模块策略收紧、全局上限、SQL 契约与前端接入静态断言。
 * 复用约定：直接调用 service 侧纯函数构造策略，读取 schema、迁移与源码做静态断言，不连接数据库。
 * 关键约束：模块策略只能收紧全局白名单与上限；模块目录由模块 SQL 迁移声明式维护；前端不得写死模块策略。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ALLOWED_UPLOAD_EXTENSIONS, ALLOWED_UPLOAD_MIMES, MAX_UPLOAD_BYTES } from '@packages/contracts'
import type { FileModuleOption } from '@packages/contracts'
import { detectUploadMimeFromMagic, isValidUploadTail } from '@packages/shared-utils/media-verify'
import { assertModulePolicyAllowed, buildUploadPolicy } from '../cloudfunctions/service/lib/media'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('模块上传策略计算', () => {
    it('未指定模块时返回全局策略且不含 module 字段', () => {
        const policy = buildUploadPolicy(null)
        expect(policy.maxBytes).toBe(MAX_UPLOAD_BYTES)
        expect(policy.allowedMimes).toEqual([...ALLOWED_UPLOAD_MIMES])
        expect(policy.allowedExtensions).toEqual([...ALLOWED_UPLOAD_EXTENSIONS])
        expect(policy.module).toBeUndefined()
    })

    it('模块上限只收紧不放宽，策略白名单取全局交集', () => {
        const module: FileModuleOption = {
            key: 'product',
            label: '商品',
            order: 20,
            maxBytes: 5 * 1024 * 1024,
            policy: {
                allowedMimes: ['image/jpeg', 'image/png', 'application/zip'],
                allowedExtensions: ['jpg', 'png', 'exe'],
            },
        }
        const policy = buildUploadPolicy(module)
        expect(policy.module).toBe('product')
        expect(policy.maxBytes).toBe(5 * 1024 * 1024)
        expect(policy.allowedMimes).toEqual(['image/jpeg', 'image/png'])
        expect(policy.allowedExtensions).toEqual(['jpg', 'png'])
        expect(() => assertModulePolicyAllowed(policy, 'image/png', 'uploads/1/ab/a.png')).not.toThrow()
        expect(() => assertModulePolicyAllowed(policy, 'image/gif', 'uploads/1/ab/a.gif')).toThrowError(
            expect.objectContaining({ status: 400, code: 'MEDIA_TYPE_UNSUPPORTED' }),
        )
        expect(() => assertModulePolicyAllowed(policy, 'image/png', 'uploads/1/ab/a.webp')).toThrowError(
            expect.objectContaining({ status: 400, code: 'MEDIA_TYPE_UNSUPPORTED' }),
        )
    })

    it('模块上限大于全局上限时回落全局上限', () => {
        const policy = buildUploadPolicy({
            key: 'avatar',
            label: '头像',
            order: 1,
            maxBytes: MAX_UPLOAD_BYTES * 2,
        })
        expect(policy.maxBytes).toBe(MAX_UPLOAD_BYTES)
        expect(policy.allowedMimes).toEqual([...ALLOWED_UPLOAD_MIMES])
    })

    it('模块可声明允许文档类型（白名单子集）', () => {
        const policy = buildUploadPolicy({
            key: 'doc',
            label: '文档',
            order: 3,
            policy: {
                allowedMimes: ['application/pdf', 'application/zip'],
                allowedExtensions: ['pdf', 'exe'],
            },
        })
        expect(policy.allowedMimes).toEqual(['application/pdf'])
        expect(policy.allowedExtensions).toEqual(['pdf'])
        expect(() => assertModulePolicyAllowed(policy, 'application/pdf', 'uploads/1/ab/a.pdf')).not.toThrow()
        expect(() => assertModulePolicyAllowed(policy, 'application/msword', 'uploads/1/ab/a.doc')).toThrowError(
            expect.objectContaining({ status: 400, code: 'MEDIA_TYPE_UNSUPPORTED' }),
        )
    })
})

function buildZip(entries: readonly string[]): Uint8Array {
    const encoder = new TextEncoder()
    const nameBytes = entries.map((entry) => encoder.encode(entry))
    const centralSize = nameBytes.reduce((sum, name) => sum + 46 + name.length, 0)
    const localStub = new Uint8Array([0x50, 0x4b, 0x03, 0x04])
    const total = localStub.length + centralSize + 22
    const bytes = new Uint8Array(total)
    let offset = 0
    bytes.set(localStub, offset)
    offset += localStub.length
    const centralOffset = offset
    const setUint16 = (at: number, value: number): void => {
        bytes[at] = value & 0xff
        bytes[at + 1] = (value >> 8) & 0xff
    }
    const setUint32 = (at: number, value: number): void => {
        bytes[at] = value & 0xff
        bytes[at + 1] = (value >> 8) & 0xff
        bytes[at + 2] = (value >> 16) & 0xff
        bytes[at + 3] = (value >> 24) & 0xff
    }
    for (const name of nameBytes) {
        setUint32(offset, 0x02014b50)
        setUint16(offset + 28, name.length)
        bytes.set(name, offset + 46)
        offset += 46 + name.length
    }
    setUint32(offset, 0x06054b50)
    setUint16(offset + 10, entries.length)
    setUint32(offset + 12, centralSize)
    setUint32(offset + 16, centralOffset)
    return bytes
}

describe('文档类型魔数与内容核验', () => {
    it('识别 PDF、OLE 与 OOXML，并校验 ZIP 目录含主文档', () => {
        const pdf = new TextEncoder().encode('%PDF-1.7\nbody\n%%EOF')
        expect(detectUploadMimeFromMagic(pdf.subarray(0, 1024), 'pdf', pdf)).toBe('application/pdf')
        expect(isValidUploadTail('application/pdf', pdf.subarray(-1024))).toBe(true)
        expect(detectUploadMimeFromMagic(pdf.subarray(0, 1024), 'docx', pdf)).toBeNull()

        const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0])
        expect(detectUploadMimeFromMagic(ole, 'doc', ole)).toBe('application/msword')
        expect(detectUploadMimeFromMagic(ole, 'xls', ole)).toBe('application/vnd.ms-excel')

        const docx = buildZip(['[Content_Types].xml', 'word/document.xml'])
        expect(detectUploadMimeFromMagic(docx.subarray(0, 1024), 'docx', docx)).toBe(
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        )
        expect(
            isValidUploadTail(
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                docx.subarray(-1024),
                docx,
            ),
        ).toBe(true)
        expect(detectUploadMimeFromMagic(docx.subarray(0, 1024), 'xlsx', docx)).toBeNull()
        const fakeDocx = buildZip(['[Content_Types].xml', 'xl/workbook.xml'])
        expect(detectUploadMimeFromMagic(fakeDocx.subarray(0, 1024), 'docx', fakeDocx)).toBeNull()
    })

    it('前端上传核心使用上传白名单与文档检测', () => {
        const upload = read('apps/src/pages/Uploads/services/file.upload.ts')
        expect(upload).toContain('detectUploadMimeFromMagic')
        expect(upload).toContain('UPLOAD_EXTENSION_MIME')
    })
})

describe('模块目录 SQL 与迁移同步', () => {
    it('表结构包含策略、来源与版本列', () => {
        const domain = read('packages/database/schema/0024_files_domain.sql')
        expect(domain).toContain('policy       JSONB NOT NULL DEFAULT')
        expect(domain).toContain("source       TEXT NOT NULL DEFAULT 'admin'")
        expect(domain).toContain('version      INTEGER NOT NULL DEFAULT 1')
        expect(domain).toContain('ck_file_module_source')
        expect(domain).toContain('ck_file_module_version')
    })

    it('历史 0141 迁移保留管理 RPC，最终态 schema 已移除并由 0155 迁移清理', () => {
        const schema = read('packages/database/schema/0025_files_rpc.sql')
        const migration = read('packages/database/migrations/0141_file_module_policy.sql')
        const dropMigration = read('packages/database/migrations/0155_drop_file_module_admin_rpc.sql')
        expect(migration).toContain('ALTER TABLE cbos.file_module ADD COLUMN IF NOT EXISTS policy')
        expect(migration).toContain('CREATE OR REPLACE FUNCTION public.file_module_admin_list')
        for (const fn of ['file_module_admin_list', 'file_module_upsert', 'file_module_delete', 'file_module_sync']) {
            expect(schema).not.toContain(`FUNCTION public.${fn}`)
            expect(dropMigration).toContain(`DROP FUNCTION IF EXISTS public.${fn}(`)
        }
        expect(schema).toContain('CREATE OR REPLACE FUNCTION public.file_module_list')
        expect(schema).not.toContain('v_expected_version')
    })

    it('file_record 在 RPC 层复验模块 MIME 与扩展名策略', () => {
        const schema = read('packages/database/schema/0025_files_rpc.sql')
        expect(schema).toContain("jsonb_typeof(v_policy->'allowedMimes') = 'array'")
        expect(schema).toContain("((v_policy->'allowedMimes') ? v_mime)")
        expect(schema).toContain("((v_policy->'allowedExtensions') ? v_ext)")
        expect(schema).toContain("code', 'INVALID_MODULE'")
        expect(schema).toContain("message', '文件大小超出模块上限'")
    })

    it('file_module_upsert 管理 RPC 已从最终态 schema 移除', () => {
        const schema = read('packages/database/schema/0025_files_rpc.sql')
        expect(schema).not.toContain('v_expected_version bigint')
        expect(schema).not.toContain("code', 'CONFLICT'")
        expect(schema).not.toContain("source = 'admin'")
        expect(schema).not.toContain(", 'module', 1)")
    })
})

describe('服务端与前端扩展接入', () => {
    it('service 路由按模块计算策略并在登录与凭证链路校验，不再暴露模块管理端点', () => {
        const routes = read('cloudfunctions/service/routes/file.ts')
        const fields = read('cloudfunctions/service/routes/fields.ts')
        const shared = read('cloudfunctions/service/routes/shared.ts')
        expect(routes).toContain('buildUploadPolicy')
        expect(routes).toContain('assertModulePolicyAllowed')
        expect(routes).toContain('loadEnabledModule')
        expect(routes).not.toContain('fileModuleSyncSchema')
        expect(routes).not.toContain('sanitizePolicy')
        expect(fields).toContain('fileUploadPolicySchema')
        expect(fields).toContain('sizeBytes: z.number().int().min(0).max(104857600).optional()')
        expect(fields).not.toContain('fileModuleUpsertSchema')
        expect(fields).not.toContain('fileModuleSyncSchema')
        expect(shared).not.toContain('/admin/file-module/')
    })

    it('前端上传先取模块策略，模块声明注入注册上下文且不暴露模块管理入口', () => {
        const upload = read('apps/src/pages/Uploads/services/file.upload.ts')
        const uploadDialog = read('apps/src/pages/Uploads/layout/FileUploadDialog.tsx')
        const context = read('apps/src/register/context.ts')
        const provider = read('apps/src/register/provider.tsx')
        const main = read('apps/src/main.tsx')
        const page = read('apps/src/pages/Uploads/FilesPage.tsx')
        const service = read('apps/src/pages/Uploads/services/file.service.ts')
        expect(upload).toContain('fileService.uploadPolicy(module)')
        expect(upload).toContain('xhr.upload.onprogress')
        expect(upload).not.toContain('MAX_UPLOAD_BYTES')
        expect(uploadDialog).toContain('useUploadPolicy(module)')
        expect(uploadDialog).toContain('<Progress value={item.progress} />')
        expect(context).toContain('fileModules: readonly FileModuleDefinition[]')
        expect(provider).toContain('fileModules = []')
        expect(main).toContain('fileModules={aggregated.fileModules}')
        expect(page).toContain('FileUploadDialog')
        expect(page).toContain('activeUploadModule')
        expect(page).not.toContain('FileModuleManagerDialog')
        expect(page).not.toContain('useFileModuleAdmin')
        expect(service).not.toContain('moduleSync')
        expect(service).not.toContain('moduleAdminList')
    })

    it('Options 管理页接入公开开关与公开白名单管理', () => {
        const service = read('apps/src/services/options.service.ts')
        const page = read('apps/src/pages/Options/OptionsPage.tsx')
        const editor = read('apps/src/pages/Options/layout/OptionEditorDialog.tsx')
        expect(service).toContain('isPublic?: boolean')
        expect(service).toContain('listPublicKeys')
        expect(service).toContain('setPublicKey')
        expect(page).toContain('PublicOptionDialog')
        expect(editor).toContain('onFormIsPublicChange')
    })

    it('自定义内容类型可通过通用路由进入列表与编辑', () => {
        const router = read('apps/src/register/router.ts')
        const page = read('apps/src/pages/Content/ContentPage.tsx')
        const editor = read('apps/src/pages/Content/hook/usePostEditor.ts')
        expect(router).toContain("path: '/content/type/:postType'")
        expect(page).toContain('useParams')
        expect(page).toContain('routePostType')
        expect(editor).toContain('/content/type/${encodeURIComponent(postType)}')
    })
})
