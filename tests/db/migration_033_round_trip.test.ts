import { describe, expect, test } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransactionSql } from 'postgres';
import { withRole } from '../setup/db.js';

/**
 * MIGRATION 033 REVERSES TO EXACTLY THE 032 STATE AND RE-APPLIES TO EXACTLY ITS OWN
 * (R-2026-09-30-221 GT), in the idiom of tests/db/migration_032_round_trip.test.ts.
 *
 * What the functions do is tests/db/session_limits.test.ts, tests/db/session_job_state.test.ts and
 * tests/db/retention_jobs.test.ts. This file is about the file: what it adds, that its down puts
 * back 027's status read and 024's pruning word for word, and that a second apply does not switch
 * the job back on.
 *
 * THE STATE COMPARED: the three functions by definition and ACL, the pruning's comment, the job's
 * schedule, command, user and active flag, and the ledger row. The 032 state's two bodies are read
 * from 027's and 024's own files, never from the down that is being tested.
 *
 * EVERY LEG RUNS INSIDE ONE ROLLED-BACK TRANSACTION. Every migration above 033 is reversed first
 * (none today).
 */

const MIG_DIR = join(import.meta.dirname, '..', '..', 'database', 'migrations');
const LEDGER = '033_session_limits.sql';
const file = (f: string): string => readFileSync(join(MIG_DIR, f), 'utf8');
const FORWARD = file(LEDGER);
const DOWN = file('033_session_limits.down.sql');
const LATER = readdirSync(MIG_DIR).filter((f) => /^\d{3}_.*\.sql$/.test(f) && !f.endsWith('.down.sql') && f > LEDGER).sort();
const JOB = 'openbed_end_overdue_auth_sessions';

const inTx = <T>(fn: (tx: TransactionSql) => Promise<T>): Promise<T> =>
  withRole('postgres', null, async (tx) => {
    for (const f of LATER.slice().reverse()) await tx.unsafe(file(f.replace(/\.sql$/, '.down.sql')));
    return fn(tx);
  });

function bodyFrom(f: string, fn: string): string {
  const m = new RegExp(`^CREATE OR REPLACE FUNCTION ${fn.replace('.', '\\.')}\\([\\s\\S]*?AS \\$FN\\$([\\s\\S]*?)^\\$FN\\$;$`, 'm').exec(file(f));
  if (m === null) throw new Error(`no body for ${fn} in ${f}`);
  return m[1] ?? '';
}

interface State { bodies: Record<string, string>; acls: Record<string, string>; comment: string; job: Record<string, unknown> | null; ledger: number }

async function state(tx: TransactionSql): Promise<State> {
  const fns = await tx.unsafe<{ fn: string; src: string; acl: string }[]>(
    `select 'app.' || proname as fn, prosrc as src, coalesce(proacl::text, 'default') || ' ' || prosecdef || ' ' || provolatile::text || ' ' || proconfig::text as acl
       from pg_proc where pronamespace = 'app'::regnamespace and proname in ('end_overdue_auth_sessions', 'prune_ended_auth_sessions', 'scheduler_status') order by 1`,
  );
  const [c] = await tx.unsafe<{ c: string }[]>(`select obj_description('app.prune_ended_auth_sessions()'::regprocedure, 'pg_proc') as c`);
  const [job] = await tx.unsafe<Record<string, unknown>[]>(`select schedule, command, username, active from cron.job where jobname = '${JOB}'`);
  const [l] = await tx.unsafe<{ n: number }[]>(`select count(*)::int as n from app.schema_migrations where filename = '${LEDGER}'`);
  return {
    bodies: Object.fromEntries(fns.map((f) => [f.fn, f.src])),
    acls: Object.fromEntries(fns.map((f) => [f.fn, f.acl])),
    comment: c?.c ?? '',
    job: job ? { ...job } : null,
    ledger: l?.n ?? -1,
  };
}

describe('migration 033 round trip', () => {
  test('the database starts in the 033 state: the new function owner-only, its job every five minutes, one ledger row', async () => {
    expect(LATER, 'the set of migrations above 033 changed: this file reverses them first, and its own state expectations must be re-read').toEqual([]);
    const s = await inTx(state);
    expect(Object.keys(s.bodies)).toEqual(['app.end_overdue_auth_sessions', 'app.prune_ended_auth_sessions', 'app.scheduler_status']);
    for (const [fn, acl] of Object.entries(s.acls)) expect(acl, fn).toMatch(/^\{postgres=X\/postgres\} true /);
    expect(s.job).toEqual({ schedule: '*/5 * * * *', command: 'select app.end_overdue_auth_sessions()', username: 'postgres', active: false });
    expect(s.comment).toContain('corrected in 033');
    expect(s.ledger).toBe(1);
  });

  test('down restores EXACTLY the 032 state — 027’s status read and 024’s pruning, word for word, and no job', async () => {
    const [start, after] = await inTx(async (tx) => {
      const a = await state(tx);
      await tx.unsafe(DOWN);
      return [a, await state(tx)];
    });
    expect(after.bodies).toEqual({
      'app.prune_ended_auth_sessions': bodyFrom('024_retention_jobs.sql', 'app.prune_ended_auth_sessions'),
      'app.scheduler_status': bodyFrom('027_scheduler_status.sql', 'app.scheduler_status'),
    });
    for (const fn of Object.keys(after.bodies)) {
      expect(after.bodies[fn], `${fn} does not discriminate the two states`).not.toBe(start.bodies[fn]);
      expect(after.acls[fn], fn).toBe(start.acls[fn]);
    }
    expect(after.comment).toContain('the later of created_at + 24 hours and its last use');
    expect(after.job).toBeNull();
    expect(after.ledger).toBe(0);
  });

  test('down twice is a no-op, and up after down restores the 033 state — idempotent over 032 and over itself', async () => {
    const [start, once, twice, back, again] = await inTx(async (tx) => {
      const a = await state(tx);
      await tx.unsafe(DOWN);
      const b = await state(tx);
      await tx.unsafe(DOWN);
      const c = await state(tx);
      await tx.unsafe(FORWARD);
      const d = await state(tx);
      await tx.unsafe(FORWARD);
      return [a, b, c, d, await state(tx)];
    });
    expect(twice).toEqual(once);
    // A job scheduled afresh is switched on; the local one was paused after the seed.
    expect(back).toEqual({ ...start, job: { ...start.job, active: true } });
    expect(again, 'a second application changed the 033 state').toEqual(back);
  });

  test('re-applied over a job that was switched off, the job stays off, and is not scheduled twice', async () => {
    const rows = await inTx(async (tx) => {
      await tx.unsafe(FORWARD);
      return tx.unsafe<{ active: boolean }[]>(`select active from cron.job where jobname = '${JOB}'`);
    });
    expect(rows.map((r) => r.active)).toEqual([false]);
  });

  test('a session already ended stays ended after the down', async () => {
    const [before, after] = await inTx(async (tx) => {
      await tx.unsafe(`insert into auth.users (id, aud, role, email) values ('0b000000-0000-4000-8000-000000000033', 'authenticated', 'authenticated', 'down-033@example.test')`);
      await tx.unsafe(`insert into auth.sessions (id, user_id, created_at, updated_at) values ('0b000000-0000-4000-8000-000000000034', '0b000000-0000-4000-8000-000000000033', now() - interval '30 hours', now())`);
      await tx.unsafe('select app.end_overdue_auth_sessions()');
      const read = async (): Promise<unknown> => (await tx.unsafe<{ x: boolean }[]>(`select not_after < now() as x from auth.sessions where id = '0b000000-0000-4000-8000-000000000034'`))[0]?.x;
      const b = await read();
      await tx.unsafe(DOWN);
      return [b, await read()];
    });
    expect([before, after]).toEqual([true, true]);
  });
});
