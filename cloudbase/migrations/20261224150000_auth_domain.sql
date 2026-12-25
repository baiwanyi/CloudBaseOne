-- ============================================================================
-- 0001_auth_domain：认证域 PostgreSQL 表（权限 / 角色 / 用户）
--
-- 建表顺序：permissions → roles → users（users.role_key 通过外键引用 roles.key）。
-- 权限模型：角色内联 permissions JSONB 数组（替代关联表），admin 角色在代码层取权限字典全量。
-- 用户身份：uid 为 CloudBase Auth UID，身份与密码由 CloudBase Auth 托管，本表只存映射与扩展资料；password_changed_at 供换票核验旧令牌。
-- 幂等与安全：全部 IF NOT EXISTS；DDL 不含用户输入，业务查询一律参数化。
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS "cbos";
-- 权限字典：定义所有合法权限 key
CREATE TABLE IF NOT EXISTS "cbos".permissions (
    key        TEXT PRIMARY KEY,
    name       TEXT NOT NULL DEFAULT '',
    module     TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cms_permissions_module ON "cbos".permissions (module);
-- 角色表：内联 permissions 数组（如 ["options:read","options:update"]），默认空数组
CREATE TABLE IF NOT EXISTS "cbos".roles (
    key         TEXT PRIMARY KEY,
    name        TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- 用户表：CloudBase Auth uid 映射与扩展资料
CREATE TABLE IF NOT EXISTS "cbos".users (
    uid                 TEXT PRIMARY KEY,
    email               TEXT NOT NULL DEFAULT '',
    nickname            TEXT NOT NULL DEFAULT '',
    avatar              TEXT NOT NULL DEFAULT '',
    phone               TEXT NOT NULL DEFAULT '',
    role_key            TEXT NULL,
    password_changed_at TIMESTAMPTZ NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_cms_users_role FOREIGN KEY (role_key) REFERENCES "cbos".roles (key) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_cms_users_role_key ON "cbos".users (role_key);