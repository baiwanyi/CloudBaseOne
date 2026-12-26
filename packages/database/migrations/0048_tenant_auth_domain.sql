-- 0048_tenant_auth_domain：租户与身份底座表（tenant/tenant_user/store_user/login_log）与默认租户
-- 幂等：DDL 使用 IF NOT EXISTS，默认租户使用 ON CONFLICT DO NOTHING。
-- 安全：tenant_user/store_user/login_log 启用 ENABLE + FORCE RLS（app.current_tenant::bigint）。

-- ============================================================================
-- 0010_tenant_auth_domain：租户与身份底座表（tenant / tenant_user / store_user / login_log）
--
-- 约定：
--   tenant      租户目录（平台级，不设 tenant_id，不启用 RLS）；
--   tenant_user 员工与 CloudBase Auth UID 的映射，唯一 (tenant_id, cloudbase_uid)；
--   store_user  门店级授权，唯一 (tenant_id, store_id, user_id)，角色为租户角色子集；
--   login_log   登录审计流水，按 (tenant_id, ip) 与 (tenant_id, user_name) 建查询索引。
-- 安全：三张租户归属表启用 ENABLE + FORCE RLS，策略用 current_setting('app.current_tenant', true)::bigint；
--       不含任何用户明文敏感信息，mobile 仅存加密密文。
-- 幂等：全部 CREATE TABLE / INDEX 使用 IF NOT EXISTS，策略重建使用 IF EXISTS 先删后建。
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS cbos;

-- 租户主数据：id 为全局数值主键，与业务表 tenant_id bigint 对应
CREATE TABLE IF NOT EXISTS cbos.tenant (
    id          BIGINT PRIMARY KEY,
    code        TEXT NOT NULL,
    name        TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_code UNIQUE (code),
    CONSTRAINT ck_tenant_status CHECK (status IN ('ACTIVE', 'DISABLED'))
);

-- 员工身份映射：CloudBase Auth UID 关联租户与唯一角色（6 角色固定字典）
CREATE TABLE IF NOT EXISTS cbos.tenant_user (
    id              BIGSERIAL PRIMARY KEY,
    tenant_id       BIGINT NOT NULL REFERENCES cbos.tenant (id),
    cloudbase_uid   TEXT NOT NULL,
    user_name       TEXT NOT NULL DEFAULT '',
    mobile          TEXT NULL,
    role_code       TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'ACTIVE',
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_tenant_user_uid UNIQUE (tenant_id, cloudbase_uid),
    CONSTRAINT ck_tenant_user_role CHECK (
        role_code IN ('platform_admin', 'tenant_owner', 'store_manager', 'cashier', 'finance', 'support')
    ),
    CONSTRAINT ck_tenant_user_status CHECK (status IN ('ACTIVE', 'DISABLED'))
);

CREATE INDEX IF NOT EXISTS idx_tenant_user_tenant ON cbos.tenant_user (tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_tenant_user_role ON cbos.tenant_user (tenant_id, role_code);

-- 门店授权：租户角色之下限定门店范围（门店主数据在门店与履约模块落地后补外键）
CREATE TABLE IF NOT EXISTS cbos.store_user (
    id          BIGSERIAL PRIMARY KEY,
    tenant_id   BIGINT NOT NULL,
    store_id    BIGINT NOT NULL,
    user_id     BIGINT NOT NULL REFERENCES cbos.tenant_user (id) ON DELETE CASCADE,
    role_code   TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_store_user UNIQUE (tenant_id, store_id, user_id),
    CONSTRAINT ck_store_user_role CHECK (
        role_code IN ('platform_admin', 'tenant_owner', 'store_manager', 'cashier', 'finance', 'support')
    )
);

CREATE INDEX IF NOT EXISTS idx_store_user_tenant_user ON cbos.store_user (tenant_id, user_id);
CREATE INDEX IF NOT EXISTS idx_store_user_tenant_store ON cbos.store_user (tenant_id, store_id);

-- 登录流水：记录每次登录尝试的脱敏结果，失败原因仅存归一文案
CREATE TABLE IF NOT EXISTS cbos.login_log (
    id                  BIGSERIAL PRIMARY KEY,
    tenant_id           BIGINT NOT NULL,
    user_name           TEXT NOT NULL DEFAULT '',
    openid              TEXT NULL,
    ip                  TEXT NULL,
    user_agent          TEXT NULL,
    device_fingerprint  TEXT NULL,
    login_type          TEXT NOT NULL,
    status              TEXT NOT NULL,
    failure_reason      TEXT NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT ck_login_log_type CHECK (login_type IN ('PASSWORD', 'WECHAT')),
    CONSTRAINT ck_login_log_status CHECK (status IN ('SUCCESS', 'FAILED'))
);

CREATE INDEX IF NOT EXISTS idx_login_log_tenant_ip ON cbos.login_log (tenant_id, ip, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_login_log_tenant_user ON cbos.login_log (tenant_id, user_name, created_at DESC);

-- 租户归属表统一启用强制 RLS，租户上下文由事务内 SET LOCAL app.current_tenant 注入
DO $$
DECLARE
    tbl text;
BEGIN
    FOREACH tbl IN ARRAY ARRAY['tenant_user', 'store_user', 'login_log'] LOOP
        EXECUTE format('ALTER TABLE cbos.%I ENABLE ROW LEVEL SECURITY', tbl);
        EXECUTE format('ALTER TABLE cbos.%I FORCE ROW LEVEL SECURITY', tbl);
        EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON cbos.%I', tbl);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON cbos.%I USING (tenant_id = current_setting(''app.current_tenant'', true)::bigint) '
            || 'WITH CHECK (tenant_id = current_setting(''app.current_tenant'', true)::bigint)',
            tbl
        );
    END LOOP;
END $$;

-- 默认租户（幂等）：平台初始租户，员工映射由管理端在 tenant_user 中建档
INSERT INTO cbos.tenant (id, code, name, status)
VALUES (1, 'default', '默认租户', 'ACTIVE')
ON CONFLICT (id) DO NOTHING;
