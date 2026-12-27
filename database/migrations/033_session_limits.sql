-- ============================================================
-- 033_session_limits.sql
-- ============================================================
-- THE SESSION LIMITS, HELD BY THE DATABASE (R-2026-09-30-220 GS, -221 GT; R-2026-09-30-228 HA).
-- A sign-in ends 24 hours after it began, or 8 hours after its last use, whichever is first.
-- Today two settings of the Supabase Pro plan do that. The Free plan does not have them, so
-- before the plan changes this database does it itself. While Pro still applies, this ends
-- only sessions Pro would already refuse to renew.
--
-- HOW A SESSION IS ENDED. auth.sessions.not_after is GoTrue's own column: a refresh after it
-- is refused with 400 session_expired, and the app shows its signed-out screen (observed on
-- the local stack, GoTrue v2.196.0; tests/db/session_limits.test.ts holds it). The row is
-- ended, never deleted here: 024's job deletes it later. An access token already issued stays
-- valid until its own expiry, at most one hour, as it does under the Pro settings.
--
-- Empirical state at base: 001-032 applied locally; hosted at 032
-- (database/migrations/applied-hosted.json, recorded 2026-12-27). auth.sessions.created_at and
-- not_after are timestamptz; refreshed_at is timestamp WITHOUT time zone, written in UTC, and
-- null until the first refresh. Hosted postgres holds UPDATE on auth.sessions (the design's
-- catalogue reading, 2026-12-26). cron.job_run_details holds about 173,000 rows on hosted and
-- its primary key is runid.
--
-- WHAT IT CHANGES, and nothing else:
--   1. app.end_overdue_auth_sessions(), and the pg_cron job openbed_end_overdue_auth_sessions,
--      every five minutes. So an end is applied at most about five minutes late.
--   2. app.prune_ended_auth_sessions(): a CORRECTION to 024. 024 took a session's end as the
--      LATER of created_at + 24 hours and its last use, so one left idle was kept past the 30
--      days the privacy notice gives. The end is now not_after where it is set, otherwise the
--      EARLIER of created_at + 24 hours and last use + 8 hours. 024's job, its hour and its
--      29-day threshold do not change.
--   3. app.scheduler_status(): 027's body, with one key added: session_job_state.
--
-- WHY A STATE AND NOT ONE MORE RUN (R-2026-09-30-221 GT B). last_status is one run, and one
-- failed run must not alarm. The state reads RUNNING while any run that succeeded started in
-- the last 16 minutes: three runs at five-minute steps and one minute of grace. So one or two
-- missed or failed runs in a row read RUNNING, and the third reads STOPPED. A job that is
-- switched off reads INACTIVE and one that is not there reads ABSENT, both at once.
--
-- ITS COST DOES NOT GROW WITH THE HISTORY. It reads the newest 200 runs, backwards along the
-- primary key, and no more: ORDER BY runid DESC LIMIT 200 stops there whatever the planner
-- knows about the table (a bound written as runid > max - 200 read the whole table when it had
-- no statistics). All six openbed_ jobs together start under 30 runs in 16 minutes.
-- tests/db/session_job_state.test.ts plants 173,662 rows and counts the rows read.
--
-- DECISION 3, FACED AGAIN. 027 faced it for a probe returning exactly four keys, and its pin
-- says anything else reopens it. This adds the fifth on the ruling's order (GT B): one word
-- out of four, no session, no account, no count and no payload. public.health_probe() and
-- public.operator_scheduler_status() are not edited; both still only delegate.
--
-- GRANTS. app.end_overdue_auth_sessions() is owner-only: EXECUTE revoked from PUBLIC, anon,
-- authenticated and service_role by name, listed in packages/fixtures/function-grants.json
-- with execute []. The two replaced functions keep their ACL; the revoke is run again anyway.
--
-- NOT DONE HERE, deliberately: no session is deleted by the new job; nothing prunes
-- cron.job_run_details, which this job makes 288 rows a day longer; no hosted step is taken.
-- The hosted apply is a founder step, by the runbook's section 5.
--
-- Idempotency: CREATE OR REPLACE for the three functions; the revoke loops are repeatable;
-- cron.schedule upserts by name for the calling role and leaves `active` as it found it (017's
-- observation); COMMENT ON replaces; the ledger insert is ON CONFLICT DO NOTHING. It creates no
-- table, column or row but the job and the ledger row.
-- ============================================================


-- ============================================================
-- 1. app.end_overdue_auth_sessions()
-- ============================================================
-- One UPDATE. It touches a session only when a limit is due to be written, so a second run in
-- the same moment changes nothing, and an end already in the past is never moved.
--   24 hours: not_after is stamped at created_at + 24 hours on the first run that sees the
--     session, so this limit holds at its exact time even if later runs are missed.
--   8 hours: stamped once the last use is 8 hours old. It cannot be stamped early, because a
--     refresh moves it.
-- An end is only ever brought forward: the WHERE takes a session with no end, one whose end is
-- later than its 24 hours, or one whose 8 idle hours are up while its end is still to come.
-- least() ignores the null of a session that is not idle.
--
-- refreshed_at is read AT TIME ZONE 'UTC' (024's note), so the result does not depend on the
-- session's TimeZone. A session never refreshed was last used when it was created.
--
-- Returns the number of sessions it stamped in this run.
CREATE OR REPLACE FUNCTION app.end_overdue_auth_sessions()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
SET row_security = off
AS $FN$
DECLARE
    v_stamped integer;
BEGIN
    UPDATE auth.sessions s
       SET not_after = least(
               s.created_at + interval '24 hours',
               CASE WHEN coalesce(s.refreshed_at AT TIME ZONE 'UTC', s.created_at) + interval '8 hours' <= now()
                    THEN coalesce(s.refreshed_at AT TIME ZONE 'UTC', s.created_at) + interval '8 hours'
               END)
     WHERE (s.not_after IS NULL OR s.not_after > now())
       AND (s.not_after IS NULL
            OR s.not_after > s.created_at + interval '24 hours'
            OR coalesce(s.refreshed_at AT TIME ZONE 'UTC', s.created_at) + interval '8 hours' <= now());
    GET DIAGNOSTICS v_stamped = ROW_COUNT;
    RETURN v_stamped;
END;
$FN$;

COMMENT ON FUNCTION app.end_overdue_auth_sessions() IS
    'The session limits (033): sets auth.sessions.not_after so that a sign-in ends 24 hours '
    'after it began or 8 hours after its last use, whichever is first. Ends a session and never '
    'deletes one. Run every five minutes by the pg_cron job openbed_end_overdue_auth_sessions.';


-- ============================================================
-- 2. app.prune_ended_auth_sessions() -- 024's, with the session's real end.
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
     WHERE coalesce(s.not_after,
                    least(s.created_at + interval '24 hours',
                          coalesce(s.refreshed_at AT TIME ZONE 'UTC', s.created_at) + interval '8 hours'))
           < now() - interval '29 days';

    DELETE FROM auth.refresh_tokens t WHERE t.session_id = ANY (v_ids);
    DELETE FROM auth.sessions s WHERE s.id = ANY (v_ids);
    GET DIAGNOSTICS v_pruned = ROW_COUNT;
    RETURN v_pruned;
END;
$FN$;

COMMENT ON FUNCTION app.prune_ended_auth_sessions() IS
    'The retention schedule''s session pruning (024, corrected in 033): deletes every '
    'auth.sessions row (and its refresh tokens, explicitly) whose end is more than 29 days ago. '
    'The end is not_after where it is set, otherwise the earlier of created_at + 24 hours and '
    'last use + 8 hours. Run daily at 02:27 UTC by the pg_cron job '
    'openbed_prune_ended_auth_sessions, so every session is deleted within 30 days of its end '
    '(R-2026-09-27-137 DM-1, R-2026-09-30-221 GT 5).';


-- ============================================================
-- 3. app.scheduler_status() -- 027's body, and session_job_state.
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
        ), '[]'::jsonb),
        -- The session job as ONE WORD (033). RUNNING: switched on, and a run that succeeded
        -- started in the last 16 minutes. Only the newest 200 runs are read.
        'session_job_state', coalesce((
            SELECT CASE
                     WHEN NOT j.active THEN 'INACTIVE'
                     WHEN EXISTS (
                          SELECT 1
                            FROM (SELECT d.jobid, d.status, d.start_time
                                    FROM cron.job_run_details d
                                   ORDER BY d.runid DESC
                                   LIMIT 200) r
                           WHERE r.jobid = j.jobid
                             AND r.status = 'succeeded'
                             AND r.start_time > now() - interval '16 minutes') THEN 'RUNNING'
                     ELSE 'STOPPED'
                   END
              FROM cron.job j
             WHERE j.jobname = 'openbed_end_overdue_auth_sessions'
               AND j.username = current_user
        ), 'ABSENT'));
END;
$FN$;


-- ============================================================
-- 4. Owner only, all three.
-- ============================================================
DO $$
DECLARE
    f text;
    r text;
BEGIN
    FOREACH f IN ARRAY ARRAY['app.end_overdue_auth_sessions()', 'app.prune_ended_auth_sessions()', 'app.scheduler_status()'] LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
        FOREACH r IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
            IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
                EXECUTE format('REVOKE ALL ON FUNCTION %s FROM %I', f, r);
            END IF;
        END LOOP;
    END LOOP;
END $$;


-- ============================================================
-- 5. The job. By-name cron.schedule upserts; see Idempotency above.
-- ============================================================
SELECT cron.schedule('openbed_end_overdue_auth_sessions', '*/5 * * * *', 'select app.end_overdue_auth_sessions()');


-- ============================================================
-- Record migration so re-apply is a no-op.
-- ============================================================
INSERT INTO app.schema_migrations (filename, applied_at)
VALUES ('033_session_limits.sql', now())
ON CONFLICT (filename) DO NOTHING;
