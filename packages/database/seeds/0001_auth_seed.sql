-- ============================================================================
-- 0001_auth_seed：认证域基础种子（权限字典 + 内置角色）
--
-- 角色：
--   admin — 超级管理员，permissions 应为权限字典全量（新增权限码时需同步本文件与代码层 admin 全量处理）
--   user  — 普通用户，默认登录角色，无额外权限
-- 幂等：ON CONFLICT DO NOTHING，可重复执行。
-- ============================================================================

INSERT INTO cbos.permissions (key, name, module) VALUES
    ('options:read', '查看系统配置', 'options'),
    ('options:update', '修改系统配置', 'options'),
    ('content:read', '查看内容', 'content'),
    ('content:update', '编辑内容', 'content'),
    ('log:read', '查看日志', 'system'),
    ('user:manage', '管理用户角色', 'auth'),
    ('user:read', '查看用户', 'auth'),
    ('user:update', '编辑用户资料', 'auth'),
    ('user:delete', '删除用户', 'auth'),
    ('role:read', '查看角色', 'auth'),
    ('role:create', '创建角色', 'auth'),
    ('role:update', '编辑角色权限', 'auth'),
    ('role:delete', '删除角色', 'auth'),
    ('permission:read', '查看权限字典', 'auth')
ON CONFLICT (key) DO NOTHING;

INSERT INTO cbos.roles (key, name, description, permissions) VALUES
    ('admin', '超级管理员', '拥有全部权限', '["options:read","options:update","content:read","content:update","log:read","user:manage","user:read","user:update","user:delete","role:read","role:create","role:update","role:delete","permission:read"]'::jsonb),
    ('user', '普通用户', '默认登录角色', '[]'::jsonb)
ON CONFLICT (key) DO NOTHING;
