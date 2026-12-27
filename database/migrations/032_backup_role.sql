-- ============================================================
-- 032_backup_role.sql
-- ============================================================
-- THE READ-ONLY ROLE FOR THE OFF-SITE BACKUP (R-2026-09-30-220 GS, the design; -221 GT, the
-- build and its decision 1). A nightly job outside this repository dumps the tables that
-- cannot be recreated, so that a lost or closed project can be rebuilt. It must not hold the
-- owner's password. This is the role it signs in as, and it can read eight tables and
-- nothing else.
--
-- Empirical state at base: 001-031 applied locally; hosted at 031
-- (database/migrations/applied-hosted.json, recorded 2026-10-08). No role of this name
-- exists on the local stack at base; hosted was not read for it, and block (a) is what
-- answers if one does. The owner role postgres reads rolsuper f, rolcreaterole t and rolbypassrls t, on
-- the local stack and (Cowork's and the design's readings) on hosted.
--
-- WHAT IT CHANGES, and nothing else:
--   a. The role openbed_backup: NOLOGIN, NOINHERIT, at most 4 connections, transactions
--      read-only by default, with no right to create, replicate or bypass row security.
--      NO PASSWORD IS SET HERE. The founder sets one, and allows the login, by hand and
--      later (R-2026-09-30-221): until then nothing can sign in as it.
--   b. USAGE on schema app, and SELECT on eight tables and on the identity sequences of
--      three of them. The list is packages/fixtures/backup-classification.json, which says
--      of every table and column of app and public whether the backup carries it, and why.
--   c. A SELECT policy for this role on the two tables that have row security forced:
--      app.facility_agreement and app.facility_reporting_approval.
--
-- WHY A POLICY AND NOT BYPASSRLS. BYPASSRLS would let the role read every row of any table
-- it is ever granted, now or by a later mistake. A policy names two tables. It has one
-- failure of its own: with row security on and NO policy, a read returns no rows and no
-- error, so a dump would be short and exit 0. tests/db/backup_role.test.ts holds the
-- policies here, and the nightly job reads the same catalogue before it dumps.
--
-- WHY THE SEQUENCES. pg_dump writes each identity sequence's position with its table and
-- fails without SELECT on it ("permission denied for sequence audit_log_id_seq", observed
-- 2026-12-26).
--
-- RE-APPLYING NEVER TOUCHES THE LOGIN OR THE PASSWORD. The CREATE is guarded, and the ALTER
-- names only the attributes this file owns. A migration that said NOLOGIN every time would
-- switch the backup off the next time it ran, and nothing here would say so.
--
-- A ROLE OF THIS NAME WITH MORE POWER STOPS THE MIGRATION. The guarded CREATE would keep
-- it. The last block of (a) reads the role back and raises BACKUP_ROLE_TOO_POWERFUL if it is
-- a superuser, can create roles or databases, can replicate, can bypass row security, or is
-- a member of any role.
--
-- NOT DONE HERE, deliberately: no grant on auth, on app.facility_contact, app.ward_account
-- or app.invite, or on any table nothing writes yet; no default privilege, so a new table is
-- NOT readable until someone lists it; no change to any table, column, function or row. No
-- hosted step is taken: the hosted apply is a founder step, by the runbook's section 5.
--
-- WHAT THE BACKUP HOLDS, in the words the ruling fixed: no contact details or sign-in
-- addresses; pseudonymous session ids only.
--
-- Idempotency: the role and each policy are created inside DO blocks guarded on the
-- catalogue; ALTER ROLE and GRANT are declarative; the ledger insert is ON CONFLICT DO
-- NOTHING. It inserts no other row and creates no table.
-- ============================================================


-- ============================================================
-- a. The role.
-- ============================================================
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'openbed_backup') THEN
        EXECUTE 'CREATE ROLE openbed_backup NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
    END IF;
END $$;

ALTER ROLE openbed_backup NOINHERIT CONNECTION LIMIT 4;
ALTER ROLE openbed_backup SET default_transaction_read_only = on;

DO $$ BEGIN
    IF EXISTS (
        SELECT 1 FROM pg_roles r
         WHERE r.rolname = 'openbed_backup'
           AND (r.rolsuper OR r.rolcreatedb OR r.rolcreaterole OR r.rolreplication OR r.rolbypassrls
                OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid))
    ) THEN
        RAISE EXCEPTION 'BACKUP_ROLE_TOO_POWERFUL'
              USING DETAIL = 'openbed_backup already exists and holds more than this migration gives it',
                    HINT = 'read pg_roles and pg_auth_members for openbed_backup and report it; do not widen this check';
    END IF;
END $$;

COMMENT ON ROLE openbed_backup IS
    'Read-only role of the nightly off-site backup (032). Reads the backed_up tables of '
    'packages/fixtures/backup-classification.json and nothing else.';


-- ============================================================
-- b. What it can read: eight tables, and the three identity sequences pg_dump asks for.
-- ============================================================
GRANT USAGE ON SCHEMA app TO openbed_backup;

GRANT SELECT ON
    app.facility,
    app.facility_ops,
    app.facility_agreement,
    app.facility_reporting_approval,
    app.ward_status,
    app.ward_status_event,
    app.audit_log,
    app.schema_migrations
TO openbed_backup;

GRANT SELECT ON SEQUENCE
    app.audit_log_id_seq,
    app.facility_reporting_approval_id_seq,
    app.ward_status_event_id_seq
TO openbed_backup;


-- ============================================================
-- c. The two tables with row security forced: every row, to this role, for reading only.
-- ============================================================
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'app.facility_agreement'::regclass AND polname = 'openbed_backup_read') THEN
        EXECUTE 'CREATE POLICY openbed_backup_read ON app.facility_agreement FOR SELECT TO openbed_backup USING (true)';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_policy WHERE polrelid = 'app.facility_reporting_approval'::regclass AND polname = 'openbed_backup_read') THEN
        EXECUTE 'CREATE POLICY openbed_backup_read ON app.facility_reporting_approval FOR SELECT TO openbed_backup USING (true)';
    END IF;
END $$;


-- ============================================================
-- Record migration so re-apply is a no-op.
-- ============================================================
INSERT INTO app.schema_migrations (filename, applied_at)
VALUES ('032_backup_role.sql', now())
ON CONFLICT (filename) DO NOTHING;
