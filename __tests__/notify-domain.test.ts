/**
 * 通知域底座测试：校验 0020/0021 与迁移逐字同步、模板与记录表 RLS/幂等索引、RPC 授权与状态机分支。
 * 复用约定：直接读取 schema 与 migration 文件做静态断言，不连接数据库。
 * 关键约束：发送按 (tenant_id, biz_key, template_key, recipient) 幂等；仅 PENDING 可置 SENT/FAILED，仅 FAILED 可重试。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const read = (path: string): string => readFileSync(resolve(process.cwd(), path), 'utf8')

const DOMAIN_SCHEMA = 'modules/mall/notify/database/schema/0020_notify_domain.sql'
const DOMAIN_MIGRATION = 'modules/mall/notify/database/migrations/0067_notify_domain.sql'
const RPC_SCHEMA = 'modules/mall/notify/database/schema/0021_notify_rpc.sql'
const RPC_MIGRATION = 'modules/mall/notify/database/migrations/0068_notify_rpc.sql'

const RPC_SIGNATURES = [
    'notify_template_list (bigint)',
    'notify_template_upsert (bigint, jsonb)',
    'notify_send (bigint, jsonb)',
    'notification_records (bigint, jsonb)',
    'notify_record_mark (bigint, bigint, text, text)',
    'notify_record_retry (bigint, bigint)',
]

describe('通知域 SQL', () => {
    it('schema 与 migration 两套文件逐字同步', () => {
        expect(read(DOMAIN_SCHEMA)).toBe(read(DOMAIN_MIGRATION))
        expect(read(RPC_SCHEMA)).toBe(read(RPC_MIGRATION))
    })

    it('模板与记录表启用 FORCE RLS 且记录具备业务幂等唯一键', () => {
        const domain = read(DOMAIN_SCHEMA)
        for (const table of ['notify_template_config', 'notification_record']) {
            expect(domain).toContain(`CREATE TABLE IF NOT EXISTS cbos.${table} (`)
            expect(domain).toContain(`'${table}'`)
        }
        expect(domain).toContain('FORCE ROW LEVEL SECURITY')
        expect(domain).toContain("current_setting(''app.current_tenant'', true)::bigint")
        expect(domain).toContain('uq_notify_template_key UNIQUE (tenant_id, template_key)')
        expect(domain).toContain('uq_notification_record UNIQUE (tenant_id, biz_key, template_key, recipient)')
        expect(domain).toContain("ck_notification_record_status CHECK (status IN ('PENDING', 'SENT', 'FAILED'))")
    })

    it('RPC 撤销 PUBLIC 仅授 service_role，发送幂等与状态流转分支完整', () => {
        const rpc = read(RPC_SCHEMA)
        for (const signature of RPC_SIGNATURES) {
            expect(rpc).toContain(`REVOKE ALL ON FUNCTION public.${signature} FROM PUBLIC;`)
            expect(rpc).toContain(`GRANT EXECUTE ON FUNCTION public.${signature} TO service_role;`)
        }
        expect(rpc).toContain("'TEMPLATE_UNAVAILABLE'")
        expect(rpc).toContain('ON CONFLICT (tenant_id, biz_key, template_key, recipient) DO NOTHING')
        expect(rpc).toContain("'isIdempotent', true")
        expect(rpc).toContain("FOR UPDATE")
        expect(rpc).toContain("v_status NOT IN ('SENT', 'FAILED')")
        expect(rpc).toContain("IF v_record.status <> 'PENDING' THEN")
        expect(rpc).toContain("IF v_record.status <> 'FAILED' THEN")
        expect(rpc).toContain('retry_count = r.retry_count + 1')
    })
})
