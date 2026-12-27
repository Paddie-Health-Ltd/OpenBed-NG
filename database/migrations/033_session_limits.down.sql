-- ============================================================
-- 033_session_limits.down.sql
-- ============================================================
-- FULL SYMMETRIC REVERSAL to the exact 032 state: the job unscheduled by name, its function
-- dropped, 027's app.scheduler_status() and 024's app.prune_ended_auth_sessions() with its
-- comment returned VERBATIM (copied from their files, not retyped), and the ledger row removed.
--
-- REVERSING THIS ENDS THE SESSION LIMITS on any plan that does not have them of its own. A
-- session already ended stays ended: not_after is not cleared, because nothing records which
-- ends this wrote.
--
-- THE APPS READ session_job_state. The health endpoint and the admin's System status built
-- with 033 report a failed reading when the key is missing, so redeploy the earlier build
-- after reversing.
--
-- Idempotency: the unschedule is guarded by name; DROP FUNCTION IF EXISTS, RESTRICT and never
-- CASCADE; CREATE OR REPLACE; COMMENT ON replaces; the ledger DELETE matches at most one row.
-- ============================================================


-- ============================================================
-- 1. The job, then its function.
-- ============================================================
SELECT cron.unschedule(jobid) FROM cron.job
 WHERE jobname = 'openbed_end_overdue_auth_sessions' AND username = current_user;

DROP FUNCTION IF EXISTS app.end_overdue_auth_sessions() RESTRICT;


-- ============================================================
-- 2. 027's app.scheduler_status(), VERBATIM.
-- ============================================================
CREATE OR REPLACE FUNCTION app.scheduler_status()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $FN$
BEGIN
    RETURN jsonb_build_object(
        'server_now', now(),
        -- The newest row by v, as /beds.json reads it. A subquery over no rows is
        -- null, and null is what this reports: an empty table is not "fresh".
        'generated_at', (SELECT s.generated_at
                           FROM public.snapshot_current s
                          ORDER BY s.v DESC
                          LIMIT 1),
        'last_snapshot_at', (SELECT h.last_snapshot_at
                               FROM app.system_heartbeat h
                              WHERE h.id),
        'jobs', coalesce((
            SELECT jsonb_agg(jsonb_build_object(
                       'name',            j.jobname,
                       'active',          j.active,
                       'schedule',        j.schedule,
                       'last_status',     d.status,
                       'last_start_time', d.start_time
                   ) ORDER BY j.jobname)
              FROM cron.job j
              LEFT JOIN LATERAL (
                   SELECT r.status, r.start_time
                     FROM cron.job_run_details r
                    WHERE r.jobid = j.jobid
                      AND r.end_time IS NOT NULL
                      AND r.start_time > now() - interval '2 days'
                    ORDER BY r.runid DESC
                    LIMIT 1) d ON true
             WHERE j.jobname LIKE 'openbed\_%'
        ), '[]'::jsonb));
END;
$FN$;


-- ============================================================
-- 3. 024's app.prune_ended_auth_sessions() and its comment, VERBATIM.
-- ============================================================
CREATE OR REPLACE FUNCTION app.prune_ended_auth_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
SET row_security = off
AS $FN$
DECLARE
    v_ids    uuid[];
    v_pruned integer;
BEGIN
    SELECT coalesce(array_agg(s.id), ARRAY[]::uuid[]) INTO v_ids
      FROM auth.sessions s
     WHERE greatest(s.created_at + interval '24 hours',
                    coalesce(s.refreshed_at AT TIME ZONE 'UTC', s.updated_at, s.created_at))
           < now() - interval '29 days';

    DELETE FROM auth.refresh_tokens t WHERE t.session_id = ANY (v_ids);
    DELETE FROM auth.sessions s WHERE s.id = ANY (v_ids);
    GET DIAGNOSTICS v_pruned = ROW_COUNT;
    RETURN v_pruned;
END;
$FN$;

COMMENT ON FUNCTION app.prune_ended_auth_sessions() IS
    'The retention schedule''s session pruning (024): deletes every auth.sessions row '
    '(and its refresh tokens, explicitly) whose end -- the later of created_at + 24 '
    'hours and its last use -- is more than 29 days ago. Run daily at 02:27 UTC by '
    'the pg_cron job openbed_prune_ended_auth_sessions, so every session is deleted '
    'within 30 days of its end (R-2026-09-27-137 DM-1).';


-- ============================================================
-- 4. The ledger row.
-- ============================================================
DELETE FROM app.schema_migrations WHERE filename = '033_session_limits.sql';
