-- 0001_auth_domain：认证域 PostgreSQL 表（权限 / 角色 / 用户）
CREATE SCHEMA IF NOT EXISTS cms;
CREATE TABLE IF NOT EXISTS cms.permissions (
    key        TEXT PRIMARY KEY,
    name       TEXT NOT NULL DEFAULT '',
    module     TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_cms_permissions_module ON cms.permissions (module);
CREATE TABLE IF NOT EXISTS cms.roles (
    key         TEXT PRIMARY KEY,
    name        TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS cms.users (
    uid        TEXT PRIMARY KEY,
    email      TEXT NOT NULL DEFAULT '',
    nickname   TEXT NOT NULL DEFAULT '',
    avatar     TEXT NOT NULL DEFAULT '',
    phone      TEXT NOT NULL DEFAULT '',
    role_key   TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CONSTRAINT fk_cms_users_role FOREIGN KEY (role_key) REFERENCES cms.roles (key) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_cms_users_role_key ON cms.users (role_key);