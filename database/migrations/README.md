# Migrations

Raw SQL, applied in lexical order by [`scripts/run_migrations.sh`](../../scripts/run_migrations.sh)
and ledgered in `app.schema_migrations`.

**The Supabase CLI does not apply these.** `[db.migrations] enabled = false` in
[`supabase/config.toml`](../../supabase/config.toml), and `supabase/migrations/`
is deliberately empty. Two runners over one schema corrupts it — the CLI uses its
own timestamp naming and its own ledger, and has no concept of a symmetric
reversal. Consequence: `supabase db reset` resets to **empty**. Use
`npm run db:reset`, which is reset + migrate + seed.

## Conventions

- `NNN_slug.sql` with a zero-padded three-digit prefix, plus a paired
  `NNN_slug.down.sql` that reverses it symmetrically.
- A `-- ===` banner naming the file, the empirical state it assumes, its
  anchors, an idempotency note, and a deployment-ordering gate.
- All DDL guarded so re-apply is a no-op.
- A footer registering the file in `app.schema_migrations`.
- The reversal drops in reverse creation order and uses `RESTRICT`, never
  `CASCADE` — a still-referenced object should raise, because that means an
  earlier migration has not been reversed yet.

Enforced by [`scripts/lint_migration_header.sh`](../../scripts/lint_migration_header.sh),
[`scripts/lint_no_drop_cascade.sh`](../../scripts/lint_no_drop_cascade.sh),
[`scripts/lint_no_replica_identity_full.sh`](../../scripts/lint_no_replica_identity_full.sh),
[`scripts/lint_sql_no_bare_not_duty_flag.sh`](../../scripts/lint_sql_no_bare_not_duty_flag.sh)
and `tests/compliance/down_migration_symmetry.test.ts`.

## The files

| # | File | Purpose |
|---|---|---|
| 001 | `app_schema_and_migration_ledger` | The `app` schema, the ledger, and **the revoke wall**. First so no table exists before the grants are locked down. Revokes `EXECUTE` on future `public` functions from `PUBLIC` *and from `anon`/`authenticated`/`service_role` by name* — revoking from `PUBLIC` alone does not remove Supabase's own by-name grants. |
| 002 | `enums` | 14 types. `tri_state` (finding **F2**) is the consequential one. Includes `gate_reason`, which the kickoff requires but does not list. Excludes `blood_status` (cut from Sprint 1) and the `REFERRER` role value — a referrer is a ward account, and the role permitted a facility-less account. |
| 003 | `app_facility_and_identity_tables` | `facility` (Nigeria bounding box, E.164 check), `facility_ops` (**the duty flags**), `ward_account` (**an account is a ward, never a person**), `facility_contact` (the one invited human per facility, deliberately erasable, carrying `agreement_accepted_at` as the evidence for the role-address clause), `device`, `invite` (**the onboarding chase list, not a credential store** — no address, no token, no expiry). Plus `app.touch_updated_at()`. |
| 004 | `app_ward_status_tables` | `ward_status` — **finding F1**, `accepting` is the ward's claim and is never derived. `ward_status_event` (append-only, the only home of `reason_code`, and carrying **no actor**), `challenge`, `ward_alert_state`, `system_heartbeat`. |
| 005 | `app_audit_referral_outbox_tables` | `audit_log` (**no personal data at all** — no actor, no detail jsonb; column list frozen by two guards), `referral` (**ward-to-ward**), `alert`, `notification_outbox`. |
| 006 | `gate_function` | `app.gate()` — **the single derivation site** for the duty-cover gate. Mirrored by `packages/gate/src/gate.ts`; the two are asserted together against one 60-row fixture. |
| 007 | `public_projection_tables` | The three public mirrors. Real tables, not views: Realtime cannot publish a view, and a table's column list can be frozen and asserted. |
| 008 | `projection_triggers` | `app.project_facility()` and triggers on **three** parents — `ward_status`, `facility_ops` and `facility`. Quiet mode is enforced here, in the projection. |
| 009 | `lga_rollup_kfloor` | `app.refresh_lga_rollup()`. Quiet facilities only, k ≥ 5, no facility over 40% of summed beds, and the all-zero cell published before any division. |
| 010 | `append_only_enforcement` | Revokes plus `ENABLE ALWAYS` triggers on the two append-only tables. **Points backwards**: after this, no later migration may rewrite their rows. |
| 011 | `read_rpcs_capped` | `app.assert_member()` and two capped RPCs. No offset parameter exists in either signature — absence is the control. |
| 012 | `indexes` | The seven from the kickoff. No PostGIS. Deliberately nothing that would make a facility-level time series fast. |
| 013 | `realtime_publication_and_grant_sweep` | Publishes the three mirrors and re-asserts every revocation from 001 now that all objects exist. **Last of Bundle 1**, because it asserts over everything that existed when it ran. It is applied and not edited; later migrations carry their own by-name grants. |
| 014 | `publish_ward_status` | **The write path.** `public.publish_ward_status()`, plus a unique partial index on `ward_status_event (ward_status_id, client_mutation_id)` that makes a retry a replay. Returns the ward's claim and the public view as separate fields, the public view read back from `ward_public`. Parameters are `text` because a client cannot name an `app` type. The snapshot is 016. |
| 015 | `ward_status_history_text_category` | **The 011 repair.** `public.ward_status_history` is dropped and recreated with a `text` category, cast inside the function, because no client can pass an `app`-typed parameter through PostgREST. The caps and grants are 011's, unchanged. |
| 016 | `snapshot` | **The snapshot.** `public.snapshot_current` (`service_role`-only: RLS forced, zero policies), `app.regenerate_snapshot()`, `app.snapshot_retention()` and `app.system_heartbeat.last_snapshot_at`. The generator reads only the two mirrors and writes only the snapshot and the heartbeat, in one transaction; `row_security = off` makes a caller without bypass fail loudly; EXECUTE is owner only. The rollup is out; the schedule is 017. |
| 017 | `snapshot_schedule` | **The schedule.** pg_cron, and two jobs run as `postgres`: `openbed_regenerate_snapshot` every minute and `openbed_refresh_lga_rollup` every five, which gives 009's refresh its first production caller. Repairs `app.refresh_lga_rollup()` with `SET row_security = off` by `CREATE OR REPLACE` (009 is frozen), because a caller activates the path where an owner without BYPASSRLS leaves a below-floor cell published. No grant; `cron` is not exposed. The down file unschedules both jobs and does not drop the extension. |
| 018 | `close_mirror_read_and_push_surfaces` | **The accumulation boundary.** Revokes `SELECT` on the three mirrors from `anon` and `authenticated` and removes them from `supabase_realtime`, so the only public read path is `/beds.json`. The 007 policies stay, unreachable. The down file restores exactly that enumerated set and no more. *(Row added 2026-09-23 by R-2026-09-23-66: this table stopped at 017 when 018 landed.)* |
| 019 | `snapshot_single_read_and_mirror_integrity` | **No ward without its facility.** `app.regenerate_snapshot()` reads both mirrors in **one statement**, so a facility committed between two reads can no longer leave its wards orphaned in the payload (016 read them in two). Adds the FK `ward_public_facility_id_fkey` and `facility_name_not_blank` on `app.facility` (a regex, because `btrim` alone lets a tab-only name through), each behind a read-only pre-check that names what it finds. Deliberately no orphan assertion in the generator: a failed run would freeze the public counts with no visible sign. |
| 020 | `operator_functions_and_listing` | **The first operator write surface, and listing.** Adds `app.facility.listed_at` (NULL = unlisted: excluded from the mirrors AND the rollup, unlike quiet mode, which still feeds the rollup) and a trigger-bumped `version`. Five `public.operator_*` functions, EXECUTE to `authenticated` only, behind `app.assert_operator()`. The provisioning gates as `app.provision_begin` / `app.provision_complete`, executable by no client role. One open invite per scope and one active account per ward, as unique indexes behind pre-checks. The backfill is a column DEFAULT, not an UPDATE, so applying it changes no public row (R-2026-09-23-71). |
| 021 | `facility_agreement_and_contact_write` | **The contact and agreement writes, with the agreement moved off the person's row.** Adds `app.facility_agreement` (accepted_on date, a version label, a signatory ROLE, withdrawn_on): the basis for processing a facility's ward data, which no erasure of the contact person may touch (R-2026-09-24-76 BD-1). Drops `facility_contact.agreement_accepted_at`, behind a pre-check that refuses rather than invent a version, and gives the contact its own trigger-bumped `version`. Adds `public.operator_record_contact`, `public.operator_record_agreement` and `public.operator_get_contact`. Restates the listing and provisioning gates to need a contact AND an unwithdrawn agreement. Restates 020's list as `public.operator_register()`, an envelope carrying `server_now`, under a new name because a return type cannot change in place. |
| 022 | `one_operator_and_reactivation` | **At most one active operator, and a switched-off ward reactivated through the gates** (R-2026-09-24-90 BR-1). A partial unique index `ward_account_one_active_operator` (role PLATFORM_ADMIN, active), behind a pre-check naming any duplicates. `app.provision_begin` is 021's body plus one arm: with an active operator, a PLATFORM_ADMIN begin is `complete` and opens nothing, so a re-run of the bootstrap makes no Auth call and a second address never becomes a second operator. `app.provision_complete` is 020's body plus reactivation of a deactivated account of the same scope, against an open invite only (audit `ward_account.reactivate`, status `reactivated`), and every one-active unique violation named by its constraint (`WARD_ALREADY_HAS_AN_ACCOUNT`, `OPERATOR_ALREADY_EXISTS`), never a raw 23505. Signatures, return types and grants unchanged; no public function. The down restores 021's begin and 020's complete verbatim and refuses while an active PLATFORM_ADMIN exists (`OPERATOR_INDEX_IN_USE`, BS-1 a). |
| 023 | `operator_register_location_and_phone` | **The operator register shows what is saved** (R-2026-09-24-98 BZ-2). `public.operator_register()` gains `lat`, `lng` and `public_phone_e164` on each facility, after `state`: 021's body verbatim with three keys added, so the admin app's edit form prefills them instead of asking the operator to retype the emergency number (BZ-1). All three are already public output (008:109-110), so no new personal data is exposed. Signature, return type and grants unchanged; `function-grants.json` unchanged, so fence 6 reads the same. The down restores 021's body verbatim. |
| 024 | `retention_jobs` | **The retention schedule's two database jobs** (R-2026-09-26-136 DL-2). `app.erase_lapsed_ward_logins()` deletes the Auth user (with its sessions and refresh tokens, explicitly) of every ward account below `PLATFORM_ADMIN` deactivated more than 29 days ago, marks `app.ward_account.login_erased_at`, and writes one audit row naming the **ward**, never the account. `app.prune_ended_auth_sessions()` deletes every session that ended more than 29 days ago. A 29-day threshold with a daily run deletes within 30 days, as the notice says (R-2026-09-27-137 DM-1). `app.check_withdrawn_facility_accounts()` fails its run, deleting nothing, while an account is still active at a facility withdrawn more than 30 days ago, so the failure shows in `cron.job_run_details` (DM-2). All three are owner-only, run daily by pg_cron as `postgres` (02:17, 02:27 and 02:37 UTC). Two CHECKs: `ward_account_erased_never_active` (an erased login never comes back) and `audit_log_login_erase_ward_only` (the jsonb 005's column guards cannot see). `app.provision_complete` gains `LOGIN_ERASED`. Restates the comment on `app.facility_contact` for G1. The down refuses while a login is marked erased. |
| 025 | `facility_reporter_role` | **The value `FACILITY_REPORTER`, alone** (R-2026-09-27-144 DT). PostgreSQL refuses to use an enum value in the transaction that added it, and the runner applies each file in its own transaction, so everything that names the value is 026. **Irreversible:** an enum value cannot be dropped, so the down removes only the ledger row, and refuses while any row holds the role (`FACILITY_REPORTER_IN_USE`). |
| 026 | `facility_reporter_and_checks` | **The facility-level reporting login, enforced; one reporting source per ward; three small fixes** (R-2026-09-27-144 DT; the rename by R-2026-09-27-145 DU). The scope CHECKs gain the reporter's arm (a facility, no category). `ward_account_one_active_reporter` allows one active reporter per facility. The trigger `trg_ward_account_one_reporting_source` locks the facility row and refuses `REPORTING_MODEL_CONFLICT` when a ward login and a reporter would both be active there, and refuses to run under REPEATABLE READ. `app.assert_member` admits the reporter where WARD_STAFF is required. `public.publish_ward_status` admits it for any ward at its own facility, as source `WARD`. `public.my_facility_wards()` is **renamed** `public.my_reporting_wards()` and carries a server-decided `can_publish`, as 021 renamed its list, because 011 re-applies over it and a return type cannot change in place. `app.provision_begin` gets one branch per role, with an ELSE that refuses. The erasure CHECK gets the reporter's arm; without it a lapsed reporter would roll back the whole daily erasure. `public.operator_register()` gains the reporting model, the reporter login's state and `retention_alert`. Also: a form CHECK on the contact email, and `operator_record_contact` refusing a malformed one by name; and the operator-only `app.facility.hefamaa_reg_no`, with its one writer `public.operator_record_registration`. The down refuses while a reporter row, a reporter's erasure row or a HEFAMAA number exists. |
| 027 | `scheduler_status` | **The scheduler's status, for the health endpoint** (R-2026-09-29-173 EW-1). `app.scheduler_status()` returns one jsonb: `server_now`, `generated_at` (the newest `snapshot_current` row by `v`, null when there is none), `last_snapshot_at`, and each `openbed_` pg_cron job's name, `active` flag, schedule and latest finished run over the last two days. Owner-only. `public.health_probe()` returns the same, read-only and STABLE, and is **executable by `service_role` alone**: the repository's first `service_role` grant, faced against decision 3 in the record (it serves no snapshot and triggers nothing). Adds no table, column or job. The down drops both functions. |
| 028 | `operator_scheduler_status` | **The operator's read of the scheduler's status, for the admin System status view** (R-2026-09-30-175 EY-2). `public.operator_scheduler_status()` calls `app.assert_operator()` and returns what `app.scheduler_status()` returns, read-only and STABLE, **executable by `authenticated` alone** (`REVOKE ... FROM PUBLIC` first: PostgreSQL's built-in PUBLIC grant, not a named default, is what reaches the client roles). No `service_role` grant; `public.health_probe()` stays the only one. Adds no table, column or job. The down drops the one function. |
| 029 | `facility_reporting_approval` | **The approved reporting model, recorded, kept as history and reconciled against the logins** (R-2026-09-30-201 GA; ruling FX P2). Adds the enum `app.reporting_model` and the table `app.facility_reporting_approval`: one row per approval, the row with the highest id for a facility in force, a job title at most and never a name, kept permanently with the acceptance record and never overwritten, and append-only by 010's pattern with a statement-level TRUNCATE trigger beyond it, so the owner is stopped too. `public.operator_record_reporting_approval(text, text, date, text)` is its one writer, `authenticated` alone: it refuses a date before the acceptance date or after today in Lagos, a facility with no agreement and a withdrawn one, copies the agreement version from the acceptance row, and appends nothing for an identical repeat of the latest approval. `app.provision_begin` gains one gate in each reporting branch (`REPORTING_MODEL_NOT_APPROVED`: a login that contradicts the latest approval, or any reporting login where none is recorded), after the "already active" exit and before `REPORTING_MODEL_CONFLICT`. `public.operator_register()` gains `approved_model`, `approved_on` and `reporting_approval_state` (four strings, or JSON null for a facility with neither an approval nor a login), the derived model computed once for both it and `reporting_model`. Inserts no row and backfills nothing. The down refuses while any approval exists (`REPORTING_APPROVALS_RECORDED`). |
| 030 | `truncate_guard_audit_tables` | **The owner stopped from truncating the two append-only tables of 010** (R-2026-09-30-205 GE). A statement-level `BEFORE TRUNCATE` trigger on `app.audit_log` and one on `app.ward_status_event`, each calling `app.raise_append_only()` and each `ENABLE ALWAYS`, created in a `DO` block guarded on `pg_trigger` as 010's and 029's are. 010's row-level triggers never see `TRUNCATE`, and its revoke does not bind the table's owner: read on the local stack at 029, the owner could empty either table in one statement. After 030 the owner is refused with `APPEND_ONLY_VIOLATION`, naming the table; a client role is refused earlier, by the privilege check (`42501`). Adds no function, grant, row or column. The down drops the two triggers and nothing else. |
| 031 | `facility_address` | **The facility's street address, public on purpose** (R-2026-09-30-214 GN; the founder's decision of 2026-10-08, superseding the 2026-10-07 position that the address stays offline, for the address only). A nullable `address` on `app.facility` (CHECK `facility_address_form`: 1 to 200 characters, trimmed, no line break anywhere, the break characters named so an interior newline cannot slip through a `.`) and on `public.facility_public`; `app.project_facility()` copies it; `public.operator_register()` returns it; **`operator_create_facility` and `operator_edit_facility` are REPLACED, not overloaded**, by an eight- and a nine-argument function that require it (the old signatures are dropped, so a caller still on them is refused "function does not exist" and never creates a facility with no address); and `app.regenerate_snapshot()` writes the address into a NEW OPTIONAL envelope key, `facility_extras`, leaving the facility and ward rows BYTE FOR BYTE as they were, because the codec throws on a facility row of the wrong width and a page already open would show the outage. **The dashboard is deployed before this is applied on hosted** (the previous Function refuses an unknown envelope key); the runbook's "031's apply" has the order. No backfill; the audit rows name the field and never the value. The down restores 020's, 021's, 029's and 019's bodies exactly and discards every address entered. |
| 032 | `backup_role` | **The read-only role of the off-site backup** (R-2026-09-30-221 GT). Creates `openbed_backup`: NOLOGIN, no password, NOINHERIT, at most four connections, read-only by default, no power to create, replicate or bypass row security. It gets `SELECT` on eight tables of `app` and on the three identity sequences `pg_dump` asks for, and one `SELECT` policy on each of `facility_agreement` and `facility_reporting_approval`, where row security is forced: without it a dump would hold no rows and report success. The list is `packages/fixtures/backup-classification.json`, which gives every table and column of `app` and `public` a class; `tests/db/backup_role.test.ts` holds both to the catalogue, so a new table or column is decided before it merges. Re-applying never touches the login or the password, and a role of this name with more power stops the migration (`BACKUP_ROLE_TOO_POWERFUL`). The down drops the policies, the grants and the role. |
| 033 | `session_limits` | **The two sign-in limits, held by the database** (R-2026-09-30-221 GT). A sign-in ends 24 hours after it began or 8 hours after its last use, whichever is first, as two Supabase Pro settings do today, so that the Free plan keeps them. `app.end_overdue_auth_sessions()` writes `auth.sessions.not_after`, which GoTrue honours, every five minutes by the pg_cron job `openbed_end_overdue_auth_sessions`; it deletes nothing. It corrects 024's `app.prune_ended_auth_sessions()`, which took a session's end as the later of its two ages and so kept an idle one past the notice's 30 days. And `app.scheduler_status()` gains one key, `session_job_state`: `RUNNING`, or `STOPPED` after three missed or failed runs in a row, `INACTIVE` or `ABSENT`; it reads at most the newest 200 rows of the run history. Its down restores 024's and 027's text word for word and leaves ended sessions ended. |

## Corrections to frozen migrations

Added 2026-12-27 by R-2026-09-30-228 HA, in the change that adds 033:

- **024, the header and comment of `app.prune_ended_auth_sessions()`** — "a session's end is
  taken as the LATER of created_at + 24 hours and its last use ... so the daily run deletes it
  within 30 days of its end". A session left idle ends 8 hours after its last use, and one in use
  ends at 24 hours, so the later of the two is never the end and the row could be kept past the
  30 days. 033 replaces the function and its comment in the database; 024's text stays as written.
- **027's header: "The external monitor polls /api/health, and /api/health needs one read: is the
  snapshot fresh, and is its pg_cron job there and switched on?"** From 033 it reads one thing
  more, `session_job_state`. Decision 3 is faced again in 033's header.

Added 2026-10-07 by R-2026-09-30-205 GE, in the change that adds 030:

- **029's comment above its statement-level `TRUNCATE` trigger** — "whether the owner can
  truncate those two tables is read on the local stack and reported with this change, and
  is not acted on here". It was true when written. Read on the local stack at 029, in the
  change that adds 030: the owner could, and 030 stops it. 029's text stays as written, and
  so does the line in its header that nothing in 029 changes what the owner can do to
  `app.audit_log` or `app.ward_status_event`: that was and is true of 029, and 030 is what
  changes it.

Added 2026-09-27 by R-2026-09-27-144 DT, from reading every comment 026 makes false or
incomplete. **Each property below still holds; what changed is the list it names.**

- **003, the comments on `app.ward_account` and `app.invite`.** They say "An auth account
  represents a ward, or a facility for admin", call `ward_account_scope_matches_role` and
  `invite_scope_matches_role` "three-arm" CHECKs, and name only FACILITY_ADMIN and
  PLATFORM_ADMIN as roles with no single ward. 026 adds a fourth arm: FACILITY_REPORTER,
  a facility's reporting login, holding a facility and no category. **The property 003
  states survives:** there is still no arm for an account without a facility below
  PLATFORM_ADMIN. The fourth arm requires a facility.
- **011's `app.assert_member`: "A FACILITY_ADMIN may do anything a WARD_STAFF may do. No
  other widening."** From 026 FACILITY_REPORTER is admitted too. 026's body says so, and
  its header lists the three callers, each confined to the caller's own facility.
  **011's `public.my_facility_wards()`** no longer exists: 026 renamed it
  `public.my_reporting_wards()` (R-2026-09-27-145 DU-1). 014:50, 014:134 and 015:44
  mention it by its old name, as the read that was live when they were written.
- **014's header: "ONLY WARD_STAFF PUBLISHES HERE."** From 026 the facility reporter
  publishes too, as source `WARD`, for any ward at its own facility. FACILITY_ADMIN is
  still refused. 026's header restates the order of checks, which is unchanged.
- **024's `audit_log_login_erase_ward_only` comment: "{"role": <a ward-level role>}".**
  026 admits `FACILITY_REPORTER` with no category as well. The erasure row still names
  no account.

A migration recorded in `database/migrations/applied-hosted.json` is frozen and is
never edited, so a false comment inside one is corrected here, and in the ruling
block that found it, rather than in the file. Recorded 2026-09-17 by the v1 sweep
(R-2026-09-17-03 and -04, the 2026-09-17 v1 sweep record, held outside this repository).
The 2026-09-15 correction to 005:211 is repeated here so every correction lives in
one place.

- **002:74** — "Use `is false` / `is not false` in SQL". Neither compiles against
  `app.tri_state` ("argument of IS FALSE must be type boolean"; observed, local
  PostgreSQL 17.6). The form is `IS NOT DISTINCT FROM 'NO'`, and its complement is
  `IS DISTINCT FROM 'NO'`.
- **003, the comment on `app.facility_contact`** — "business-contact data on a contract
  basis". Superseded by G1 (the founder's decision, 2026-09-26): the contact's details
  are held on the legitimate-interests basis (NDPA s.25(1)(f)), not contract, because
  the contact is not a party to the facility agreement. 024 restates the comment in the
  database (R-2026-09-26-136 DL-2 f); 003's text stays as written, and 024's down
  restores it verbatim.
- **004:294** — "/api/health returns 500 when it …". There is no `/api` host: both
  apps are static builds and no API directory exists. The sensor argument survives
  as `app.system_heartbeat`, read directly (R-2026-09-16-07). What replaces the
  external caller is an open design question with no kickoff.
- **005:211** — "Validation for patient information also runs at the RPC layer".
  No referral RPC exists, and nothing in any migration inspects the content of
  `ward_reply`. Only the 1000-character cap is real. First found by the v2 sweep
  (#7), and found again independently by the v1 sweep (#63, #97).
- **006:75-83** — the form is right and the stated reason is not. The comment says
  `= 'NO'` and `IS NOT DISTINCT FROM 'NO'` "diverge exactly when an argument
  arrives NULL" and the CASE branch is then "silently not taken". Observed over
  YES/UNKNOWN/NO/NULL: in a CASE arm and in a WHERE clause the two forms agree,
  because NULL and false both skip, and `app.gate()` returns NULL for a NULL flag.
  They diverge only under negation: `<> 'NO'` drops the NULL row, while
  `IS DISTINCT FROM 'NO'` keeps it. `IS NOT DISTINCT FROM` is the right choice
  because it stays total when negated.

Added 2026-09-17 by R-2026-09-17-07, from reading these two files while probing the
Realtime publication:

- **008, the quiet-mode block** — "its categories are the same eight every facility
  has". Ten since the 2026-09-09 ward-category audit, the same drift as the truth
  table's 48. The argument the sentence supports does not depend on the number.
  **The rest of that block is correct and was under-read rather than wrong:** it
  anticipated the DELETE payload a Realtime subscriber receives, named both primary
  keys, and concluded the payload "leaks nothing beyond 'this facility stopped being
  listed', which is exactly the observable fact quiet mode creates and cannot hide."
  A 2026-09-17 probe reported that payload as a finding without reading this defence;
  the defence stands and the finding was retracted.
- **013, the REALTIME AND THE THREE MIRRORS note** — "Realtime is retained for
  AUTHENTICATED ward and admin devices only". False as a property of the database:
  observed 2026-09-17, a subscriber holding only the anon key receives INSERT, UPDATE
  and DELETE events on all three mirrors, with a service-role control receiving the
  same in the same run. The REPLICA IDENTITY half of the same note is correct, and
  DEFAULT is what keeps the DELETE payload to the primary key.

## Ward-level identity

Migrations 002–005, 010–012 were amended in place on 2026-09-08, before the first
hosted push, by the 2026-09-08 ward-level-identity decision record, held outside this repository.
There are no individual accounts: an auth account represents a ward, or a facility
for admin. The audit log and the event stream contain no personal data, so they
need no retention period and no partitioning. Editing in place rather than adding
a migration 014 was possible only because no authoritative ledger existed yet —
after the first push, 010 makes the audit table's shape effectively frozen.

## Seed

[`../seed/001_synthetic_seed.sql`](../seed/001_synthetic_seed.sql) is **not** a
migration and is **not** ledgered. `scripts/seed.sh` refuses any non-local
database. Seed data that rides the migration ledger reaches every environment the
ledger reaches.
