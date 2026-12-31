-- ============================================================================
-- 0166_drop_legacy_upsert_rpc：移除 0165 追加 p_thumbnail 后残留的旧签名函数。
-- 约定：11 参函数带 p_thumbnail DEFAULT ''，删除旧 10 参函数后历史 10 参调用仍由新函数承接。
-- 安全：确保内容写入统一走包含 postmeta 封面处理的函数实现，避免旧签名绕过封面落库。
-- 幂等：DROP FUNCTION IF EXISTS 可重复执行；schema 最终态已无旧签名，无需变更。
-- ============================================================================

DROP FUNCTION IF EXISTS public.content_admin_upsert(bigint, bigint, text, text, text, text, text, text, text, jsonb);
