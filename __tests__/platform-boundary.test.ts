/**
 * 平台边界与扩展隔离测试：校验业务残留迁出、快照白名单配置化、自定义内容类型注册与文档上传约束。
 * 复用约定：读取 schema、迁移与源码做静态断言，不连接数据库。
 * 关键约束：基座 SQL 不得写死业务表或业务内容类型；文档上传需走全局上传白名单与魔数/ZIP 校验。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

describe('快照白名单配置化', () => {
    it('0035 建表并种子基座表，0034/0084 从配置表读取且不写死业务表', () => {
        const table = read('packages/database/schema/0035_snapshot_allowed_table.sql')
        expect(table).toContain('CREATE TABLE IF NOT EXISTS cbos.snapshot_allowed_table')
        expect(table).toContain("('system_config')")
        expect(table).toContain("('posts')")
        expect(table).not.toContain("'products'")
        const exportSql = read('packages/database/schema/0034_ops_snapshot_export.sql')
        const restoreSql = read('packages/database/schema/0084_snapshot_restore.sql')
        for (const sql of [exportSql, restoreSql]) {
            expect(sql).toContain('FROM cbos.snapshot_allowed_table')
            expect(sql).not.toContain("'products'")
            expect(sql).not.toContain("'orders'")
        }
    })

    it('0147 迁移包含配置表、种子与两个快照函数且与 schema 函数段一致', () => {
        const migration = read('packages/database/migrations/0147_ops_snapshot_allowed_table.sql')
        expect(migration).toContain('CREATE TABLE IF NOT EXISTS cbos.snapshot_allowed_table')
        const exportSql = read('packages/database/schema/0034_ops_snapshot_export.sql')
        const restoreSql = read('packages/database/schema/0084_snapshot_restore.sql')
        const exportFn = exportSql.slice(exportSql.indexOf('CREATE OR REPLACE FUNCTION public.ops_snapshot_export'))
        const restoreFn = restoreSql.slice(restoreSql.indexOf('CREATE OR REPLACE FUNCTION public.ops_snapshot_restore'))
        expect(migration).toContain(exportFn)
        expect(migration).toContain(restoreFn)
    })
})

describe('自定义内容类型运行时注册', () => {
    it('0036 建表与 post_type_list RPC，基座不再写死售后模板', () => {
        const sql = read('packages/database/schema/0036_post_type_registry.sql')
        expect(sql).toContain('CREATE TABLE IF NOT EXISTS cbos.post_type')
        expect(sql).toContain('FORCE ROW LEVEL SECURITY')
        expect(sql).toContain('FUNCTION public.post_type_list(p_tenant_id bigint)')
        expect(sql).toContain('REVOKE ALL ON FUNCTION public.post_type_list(bigint) FROM PUBLIC;')
        expect(read('packages/database/migrations/0146_post_type_registry.sql')).toContain(
            'CREATE TABLE IF NOT EXISTS cbos.post_type',
        )
        const register = read('packages/register/post-types.ts')
        expect(register).not.toContain('aftersale_template')
        expect(register).not.toContain('aftersale-templates')
    })

    it('内容路由经合并注册表校验 postType，公开清单不再含售后模板端点', () => {
        const helper = read('cloudfunctions/content/lib/post-type-registry.ts')
        expect(helper).toContain('buildPostTypeRegistry(custom)')
        expect(helper).toContain('内容类型未注册')
        const route = read('cloudfunctions/content/routes/post-types.ts')
        expect(route).toContain('loadPostTypeRegistry')
        const miniprogram = read('cloudfunctions/content/routes/miniprogram.ts')
        expect(miniprogram).not.toContain('aftersale')
        expect(read('cloudfunctions/content/routes/fields.ts')).not.toContain('POST_TYPE_REGISTRY')
        expect(read('packages/contracts/public-api.ts')).not.toContain('aftersale-template')
        expect(read('cloudfunctions/content/lib/rpc.ts')).toContain("rows('post_type_list'")
    })
})

describe('遗留修复迁移', () => {
    it('0148 按既有文件归属补齐缺失目录且不写死业务键', () => {
        const sql = read('packages/database/migrations/0148_restore_orphan_file_modules.sql')
        expect(sql).toContain('FROM cbos.file AS f')
        expect(sql).toContain('NOT EXISTS')
        expect(sql).toContain('ON CONFLICT (tenant_id, module_key) DO NOTHING')
        expect(sql).not.toContain("'avatar'")
        expect(sql).not.toContain("'product'")
    })

    it('0149 按表存在性清理基座内残留商品触发器与函数', () => {
        const sql = read('packages/database/migrations/0149_drop_product_file_relation_sync.sql')
        expect(sql).toContain('to_regclass(')
        expect(sql).toContain('DROP FUNCTION IF EXISTS public.sync_product_file_relations();')
    })
})

describe('文档上传白名单与校验', () => {
    it('上传白名单包含 PDF/OLE/OOXML，服务端按上传白名单而非仅媒体校验', () => {
        const contracts = read('packages/contracts/content.ts')
        expect(contracts).toContain('ALLOWED_DOCUMENT_MIMES')
        expect(contracts).toContain('ALLOWED_UPLOAD_MIMES')
        expect(contracts).toContain("pdf: 'application/pdf'")
        const fields = read('cloudfunctions/service/routes/fields.ts')
        expect(fields).toContain('z.enum(ALLOWED_UPLOAD_MIMES)')
        expect(fields).toContain('z.enum(ALLOWED_UPLOAD_EXTENSIONS)')
        const media = read('cloudfunctions/service/lib/media.ts')
        expect(media).toContain('detectUploadMimeFromMagic')
        expect(media).toContain('isValidUploadTail')
        expect(media).toContain('storage.readObject')
        expect(read('apps/src/pages/Uploads/services/file-upload.ts')).toContain('UPLOAD_EXTENSION_MIME')
    })

    it('媒体选择器只接受媒体子集，避免把文档渲染为图片/视频', () => {
        const dialog = read('packages/components/MediaPickerDialog.tsx')
        expect(dialog).toContain('mediaMimes')
        expect(dialog).toContain('ALLOWED_MEDIA_MIMES')
    })
})
