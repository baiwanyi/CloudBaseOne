-- ============================================================================
-- 0075_retire_legacy_media：退役旧媒体库表、RPC 与 posts 引用触发器
--
-- 说明：媒体与文件域已统一由 cbos.file / cbos.file_relation 与 service 文件端点承载；
--       本迁移删除旧媒体上传域三张表、旧 RPC 与 posts 旧引用触发器。
-- 幂等：全部 DROP ... IF EXISTS，可重复执行。
-- 安全：先删触发器与函数再删表，避免残留可经网关调用的旧媒体入口。
-- ============================================================================

DROP TRIGGER IF EXISTS trg_post_upload_relations ON cbos.posts;

DROP FUNCTION IF EXISTS public.content_media_list(bigint, integer, integer, text);
DROP FUNCTION IF EXISTS public.content_media_list(bigint, integer, integer, text, text);
DROP FUNCTION IF EXISTS public.content_media_get(bigint, bigint);
DROP FUNCTION IF EXISTS public.content_media_register(bigint, text, text, text, bigint, integer, integer, text, text);
DROP FUNCTION IF EXISTS public.content_media_update(bigint, bigint, text);
DROP FUNCTION IF EXISTS public.content_media_delete(bigint, bigint);
DROP FUNCTION IF EXISTS public.content_media_orphan_check(bigint, text[]);
DROP FUNCTION IF EXISTS public.content_upload_relation_sync(bigint, text, bigint, text[]);
DROP FUNCTION IF EXISTS public.content_upload_relation_list(bigint, bigint);
DROP FUNCTION IF EXISTS public.trigger_post_upload_relations();

DROP TABLE IF EXISTS cbos.upload_relations;
DROP TABLE IF EXISTS cbos.uploadmeta;
DROP TABLE IF EXISTS cbos.uploads;
