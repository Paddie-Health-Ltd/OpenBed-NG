import { afterAll, describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransactionSql } from 'postgres';
import { SessionExpiredError, SessionHolder } from '@openbed/auth';
import { signInWard } from '../setup/auth.js';
import { sql, withRole } from '../setup/db.js';
import { anonKey, apiUrl } from '../setup/local-keys.js';

/**
 * MIGRATION 033 ENDS A SIGN-IN 24 HOURS AFTER IT BEGAN OR 8 HOURS AFTER ITS LAST USE,
 * WHICHEVER IS FIRST (R-2026-09-30-220 GS C, -221 GT), and GoTrue honours the end it writes.
 *
 * WHAT IS ASSERTED.
 *   The rule, row by row, at one instant (every time is relative to the transaction's now()):
 *     the two limits, each alone and both together; a session never refreshed; the boundary; an
 *     end already past is never moved, and an earlier future end is never moved later.
 *   A second run changes nothing. No session and no refresh token is deleted. The result does
 *     not depend on the TimeZone.
 *   AGAINST THE RUNNING GoTrue: a session this function ended is refused 400 session_expired,
 *     and the console's own holder signs out.
 *
 * THE LOCAL STACK HAS THE TWO PRO SETTINGS ON (supabase/config.toml, [auth.sessions]), so a
 * session merely made old would be refused by those and prove nothing about not_after. The live
 * test therefore puts the session's ages back to new after it is ended, leaving not_after as the
 * only reason to refuse, and its control clears not_after and sees the SAME refresh token accepted.
 *
 * NOT ASSERTED HERE, deliberately: that hosted GoTrue does the same. It is a vendor property of a
 * version this repository does not pin; it is one of the founder's steps before the plan changes.
 * Nor that pg_cron runs the job: it is paused here (database/local/pause_scheduled_jobs.sql), and
 * tests/db/migration_033_round_trip.test.ts reads its schedule.
 *
 * GUARD CLASS: LIVE.
 */

const FORWARD = readFileSync(join(import.meta.dirname, '..', '..', 'database', 'migrations', '033_session_limits.sql'), 'utf8');

type Tx = TransactionSql;
/** Hours before the transaction's now(). A negative number is in the future. */
interface Case { name: string; created: number; used: number | null; notAfter: number | null; want: number }

const CASES: readonly Case[] = [
  { name: 'new, never refreshed: stamped to end at 24 hours', created: 1, used: null, notAfter: null, want: -23 },
  { name: 'in use for 30 hours: ended at 24 hours', created: 30, used: 1, notAfter: null, want: 6 },
  { name: 'idle 9 hours: ended at 8 hours idle', created: 20, used: 9, notAfter: null, want: 1 },
  { name: 'never refreshed, 9 hours old: idle since it began', created: 9, used: null, notAfter: null, want: 1 },
  { name: 'past both limits: the EARLIER end', created: 30, used: 29, notAfter: null, want: 21 },
  { name: 'idle exactly 8 hours: ended now', created: 20, used: 8, notAfter: null, want: 0 },
  { name: 'idle 7.99 hours: not ended', created: 20, used: 7.99, notAfter: null, want: -4 },
  { name: 'already stamped at 24 hours, then left idle: brought forward', created: 9, used: 8.5, notAfter: -15, want: 0.5 },
  { name: 'an end already past is not moved', created: 30, used: 29, notAfter: 2, want: 2 },
  { name: 'an earlier future end is kept', created: 2, used: 1, notAfter: -1, want: -1 },
  { name: 'a future end later than 24 hours is brought back to it', created: 2, used: 1, notAfter: -40, want: -22 },
];

async function plant(tx: Tx, c: Pick<Case, 'created' | 'used' | 'notAfter'>): Promise<string> {
  const [u] = await tx.unsafe<{ id: string }[]>(
    `insert into auth.users (id, aud, role, email) select g, 'authenticated', 'authenticated', 'l-' || left(g::text, 8) || '@example.test' from gen_random_uuid() g returning id::text as id`,
  );
  const [s] = await tx.unsafe<{ id: string }[]>(
    `insert into auth.sessions (id, user_id, created_at, updated_at, refreshed_at, not_after)
     values (gen_random_uuid(), $1, now() - make_interval(secs => $2::float8 * 3600), now() - make_interval(secs => $2::float8 * 3600),
             (now() at time zone 'UTC') - make_interval(secs => $3::float8 * 3600), now() - make_interval(secs => $4::float8 * 3600))
     returning id::text as id`,
    [u?.id, c.created, c.used, c.notAfter] as never[],
  );
  await tx.unsafe(`insert into auth.refresh_tokens (token, user_id, session_id) values ('limit-' || $1, $1, $2)`, [u?.id, s?.id] as never[]);
  if (s === undefined) throw new Error('the plant did not land');
  return s.id;
}

/** Hours before now() at which each session ends; null when it has no end. */
async function ends(tx: Tx, ids: readonly string[]): Promise<(number | null)[]> {
  const rows = await tx.unsafe<{ id: string; h: number | null }[]>(
    `select id::text as id, round(extract(epoch from now() - not_after)::numeric / 3600, 4)::float8 as h from auth.sessions where id = any($1::uuid[])`,
    [ids] as never[],
  );
  return ids.map((id) => {
    const r = rows.find((x) => x.id === id);
    if (r === undefined) throw new Error('a planted session was deleted');
    return r.h;
  });
}

const end = async (tx: Tx): Promise<number> => (await tx.unsafe<{ n: number }[]>('select app.end_overdue_auth_sessions() as n'))[0]?.n ?? -1;

/** Every case the installed function gets wrong, by name. Empty means the rule holds. */
async function limitViolations(setup: (tx: Tx) => Promise<unknown>, cases: readonly Case[] = CASES): Promise<string[]> {
  if (cases.length === 0) return ['no case was planted, so nothing was checked'];
  return withRole('postgres', null, async (tx) => {
    await setup(tx);
    const ids: string[] = [];
    for (const c of cases) ids.push(await plant(tx, c));
    await end(tx);
    const got = await ends(tx, ids);
    return cases.flatMap((c, i) => (got[i] === c.want ? [] : [`${c.name}: wanted ${c.want}, got ${got[i]}`]));
  });
}

/** 033 with one piece of its session function changed, and the change confirmed. */
function changed(needle: string, replacement: string): (tx: Tx) => Promise<unknown> {
  const text = FORWARD.replaceAll(needle, replacement);
  expect(text, `the plant did not land: ${needle}`).not.toBe(FORWARD);
  return (tx) => tx.unsafe(text);
}

describe('app.end_overdue_auth_sessions() — the two limits', () => {
  test('real function is accepted — every session ends when the earlier limit says', async () => {
    const v = await limitViolations(async () => undefined);
    expect(v, v.join('\n')).toEqual([]);
  });

  test('plant — a 24-hour limit written as 25 is rejected', async () => {
    const v = await limitViolations(changed(`s.created_at + interval '24 hours'`, `s.created_at + interval '25 hours'`));
    expect(v.join('\n')).toContain('in use for 30 hours: ended at 24 hours: wanted 6, got 5');
  });

  test('plant — an idle limit written as 12 hours is rejected', async () => {
    const v = await limitViolations(changed(`interval '8 hours'`, `interval '12 hours'`));
    expect(v.join('\n')).toContain('idle 9 hours: ended at 8 hours idle: wanted 1, got -4');
  });

  test('plant — a function that forgets an earlier end is rejected', async () => {
    const past = await limitViolations(changed(`s.not_after IS NULL OR s.not_after > now()`, `true`));
    expect(past.join('\n')).toContain('an end already past is not moved: wanted 2, got 21');
    const future = await limitViolations(changed(`OR s.not_after > s.created_at + interval '24 hours'`, `OR true`));
    expect(future.join('\n')).toContain('an earlier future end is kept: wanted -1, got -22');
  });

  test('anti-vacuity — a function that does nothing fails, and so does an empty list of cases', async () => {
    const v = await limitViolations((tx) => tx.unsafe(`create or replace function app.end_overdue_auth_sessions() returns integer language sql as 'select 0'`));
    expect(v.length, v.join('\n')).toBe(CASES.filter((c) => c.want !== c.notAfter).length);
    expect(await limitViolations(async () => undefined, [])).toEqual(['no case was planted, so nothing was checked']);
  });

  test('a second run stamps nothing, and nothing is ever deleted', async () => {
    const r = await withRole('postgres', null, async (tx) => {
      const ids: string[] = [];
      for (const c of CASES) ids.push(await plant(tx, c));
      const count = async (): Promise<unknown> => (await tx.unsafe('select (select count(*)::int from auth.sessions) as s, (select count(*)::int from auth.refresh_tokens) as t'))[0];
      const before = await count();
      const first = await end(tx);
      const once = await ends(tx, ids);
      return { before, first, once, second: await end(tx), twice: await ends(tx, ids), after: await count() };
    });
    expect(r.first).toBeGreaterThanOrEqual(CASES.filter((c) => c.want !== c.notAfter).length);
    expect(r.second, 'a second run in the same moment stamped a session again').toBe(0);
    expect(r.twice).toEqual(r.once);
    expect(r.after, 'the function deleted a session or a refresh token').toEqual(r.before);
  });

  test('the result does not move with the TimeZone, and a bare refreshed_at would', async () => {
    const atKiritimati = (setup?: (tx: Tx) => Promise<unknown>) => (tx: Tx): Promise<unknown> =>
      (setup?.(tx) ?? Promise.resolve()).then(() => tx.unsafe(`set local timezone = 'Pacific/Kiritimati'`));
    expect(await limitViolations(atKiritimati())).toEqual([]);
    const bare = await limitViolations(atKiritimati(changed(`s.refreshed_at AT TIME ZONE 'UTC'`, 's.refreshed_at')));
    expect(bare.length, 'the plant does not discriminate').toBeGreaterThan(0);
  });
});

describe('against the running GoTrue', () => {
  const EMAIL = `session-limit-${Date.now()}@ward.invalid`;
  afterAll(async () => {
    await sql()`delete from auth.users where email = ${EMAIL}`;
  });

  async function refresh(token: string): Promise<{ status: number; body: Record<string, unknown> }> {
    const res = await fetch(`${apiUrl()}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: anonKey(), Authorization: `Bearer ${anonKey()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: token }),
      signal: AbortSignal.timeout(12_000),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  test('a session 033 ended is refused with 400 session_expired, for not_after alone, and the console signs out', async () => {
    const db = sql();
    const session = await signInWard(EMAIL);
    const age = async (created: string, used: string | null): Promise<void> => {
      const rows = await db`update auth.sessions set created_at = now() - ${created}::interval,
          refreshed_at = (now() at time zone 'UTC') - ${used}::interval where id = ${session.sessionId}::uuid returning id`;
      expect(rows.length, 'the session was not aged').toBe(1);
    };
    const notAfter = async (): Promise<number | null> =>
      (await db<{ h: number | null }[]>`select round(extract(epoch from now() - not_after)::numeric / 3600, 1)::float8 as h from auth.sessions where id = ${session.sessionId}::uuid`)[0]?.h ?? null;

    // In use, and stamped early to end at 24 hours: GoTrue still renews it, and the end stays.
    await db`select app.end_overdue_auth_sessions()`;
    expect(await notAfter()).toBe(-24);
    const renewed = await refresh(session.refreshToken);
    expect(renewed.status, JSON.stringify(renewed.body)).toBe(200);
    expect(await notAfter(), 'a renewal cleared the end').toBe(-24);
    const token = String(renewed.body['refresh_token']);

    // Left idle for 9 hours: the function ends it. Then its ages are put back to new, so that
    // not_after is the only thing left for GoTrue to refuse on.
    await age('9 hours', '9 hours');
    await db`select app.end_overdue_auth_sessions()`;
    expect(await notAfter()).toBe(1);
    await age('0 seconds', '0 seconds');
    const refused = await refresh(token);
    expect({ status: refused.status, code: refused.body['error_code'] }, JSON.stringify(refused.body)).toEqual({ status: 400, code: 'session_expired' });

    const holder = new SessionHolder({ apiUrl: apiUrl(), anonKey: anonKey(), session: { ...session, refreshToken: token, expiresAt: Math.floor(Date.now() / 1000) - 10 } });
    await expect(holder.accessToken()).rejects.toThrow(SessionExpiredError);
    expect(holder.signedOut, 'the console kept an ended session').toBe(true);

    // CONTROL: the same token, with not_after cleared and nothing else changed, is accepted.
    await db`update auth.sessions set not_after = null where id = ${session.sessionId}::uuid`;
    const accepted = await refresh(token);
    expect(accepted.status, `the refusal was not for not_after: ${JSON.stringify(accepted.body)}`).toBe(200);
  });
});
