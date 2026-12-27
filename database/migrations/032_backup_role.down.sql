-- ============================================================
-- 032_backup_role.down.sql
-- ============================================================
-- FULL SYMMETRIC REVERSAL to the exact 031 state: the two policies, every grant and the role
-- openbed_backup go, and nothing else.
--
-- REVERSING THIS STOPS THE OFF-SITE BACKUP. The role's password and its login go with it,
-- and re-applying 032 creates the role again with neither: the founder sets both again by
-- hand. It exists so the migration sequence is reversible in development and CI.
--
-- The revokes come first because PostgreSQL refuses to drop a role that still holds a
-- privilege. They are named one by one, so a grant this file does not know about makes the
-- DROP fail and name the object, rather than being swept away unseen.
--
-- Idempotency: DROP POLICY IF EXISTS; the rest runs only while the role exists; the ledger
-- DELETE matches at most one row.
-- ============================================================

DROP POLICY IF EXISTS openbed_backup_read ON app.facility_agreement;
DROP POLICY IF EXISTS openbed_backup_read ON app.facility_reporting_approval;

DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'openbed_backup') THEN
        REVOKE SELECT ON SEQUENCE app.audit_log_id_seq, app.facility_reporting_approval_id_seq,
                                  app.ward_status_event_id_seq FROM openbed_backup;
        REVOKE SELECT ON app.facility, app.facility_ops, app.facility_agreement,
                         app.facility_reporting_approval, app.ward_status, app.ward_status_event,
                         app.audit_log, app.schema_migrations FROM openbed_backup;
        REVOKE USAGE ON SCHEMA app FROM openbed_backup;
        DROP ROLE openbed_backup;
    END IF;
END $$;

DELETE FROM app.schema_migrations WHERE filename = '032_backup_role.sql';
