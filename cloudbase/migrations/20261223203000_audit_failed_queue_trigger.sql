CREATE OR REPLACE FUNCTION public.trigger_audit_failed_queue()
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
    PERFORM tencentdb_scf.tencentdb_scf_post(
        path := '/v1/functions/auditor',
        headers := '{}'::jsonb,
        body := json_build_object('action', 'cleanup', 'timestamp', now()::text)::text,
        sync := false,
        timeout_milliseconds := 15000
    );
END;
$$;