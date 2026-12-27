import postgres from 'postgres';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dbUrl, apiUrl, anonKey } from './local-keys.js';

/**
 * Shared database harness for the `db` project.
 *
 * TWO HAZARDS THIS FILE EXISTS TO CLOSE, both specific to postgres.js and both
 * silent when they bite.
 *
 * 1. THE POOL LEAKS ROLES. `postgres.js` pools connections and a bare `SET ROLE`
 *    persists on a connection after it is returned to the pool. A later test
 *    picking up that connection then runs as `anon` without asking, and either
 *    fails mysteriously or -- much worse -- PASSES an assertion that was meant
 *    to run as someone else. `max: 1` plus `withRole()`'s `SET LOCAL` inside a
 *    transaction makes the role reset at commit, structurally.
 *
 * 2. THE PROCESS HANGS. An un-ended pool keeps the event loop alive and vitest
 *    never exits. tests/setup/global-setup.ts calls `endPool()` in teardown.
 */

let pool: ReturnType<typeof postgres> | null = null;

export function sql(): ReturnType<typeof postgres> {
  pool ??= postgres(dbUrl(), {
    // See hazard 1. Do not raise this without replacing withRole().
    max: 1,
    onnotice: () => {},
    // Fail fast and loudly. A `db` test that cannot reach the database must
    // FAIL, never skip: a skipped test reports the same green as a passing one,
    // and this suite is the only evidence the security boundary holds.
    connect_timeout: 10,
  });
  return pool;
}

/**
 * A SECOND, INDEPENDENT CONNECTION -- for interleaving only.
 *
 * WHY IT HAS TO EXIST. `sql()` is pinned at `max: 1` (hazard 1 above), which is
 * the right call and is load-bearing for every RLS probe in this suite. It also
 * makes TWO CONCURRENT TRANSACTIONS IMPOSSIBLE, and that quietly made Bundle 3's
 * stated definition of done unwritable: "both connections read version = 1, both
 * write, exactly one succeeds and the other sees a conflict carrying the winner's
 * value" cannot be expressed on a pool of one. The optimistic-locking test that
 * matters most is the one the harness structurally prevented.
 *
 * NEVER USE THIS FOR A ROLE-SWITCHING TEST. Not "prefer not to" -- never.
 * `max: 1` plus withRole()'s `SET LOCAL` is what makes a role reset at commit
 * STRUCTURALLY rather than by convention: with one connection there is no other
 * connection for a role to leak onto. A second pool reintroduces exactly the
 * hazard the first one closes, and it reintroduces it in the silent direction --
 * a test picking up a connection still sitting in `anon` does not error, it
 * PASSES an assertion that was meant to run as someone else.
 *
 * So this connection is for one thing: holding a second transaction open while
 * the first one is also open, as the same role, to observe an interleaving.
 * If you are reaching for it to switch roles, the test you are writing belongs
 * on withRole() and the thing you actually need is a different assertion.
 */
let poolSecond: ReturnType<typeof postgres> | null = null;

export function sqlSecond(): ReturnType<typeof postgres> {
  poolSecond ??= postgres(dbUrl(), {
    // Also 1, and for the same reason -- this is a SECOND single connection, not
    // a pool. Two is the number the concurrency tests need; more would put the
    // role-leak hazard back without buying an assertion anyone has asked for.
    max: 1,
    onnotice: () => {},
    connect_timeout: 10,
  });
  return poolSecond;
}

export async function endPool(): Promise<void> {
  // Both, always. An un-ended pool keeps the event loop alive and vitest never
  // exits -- hazard 2 -- and a teardown that ends one of two is the same defect
  // wearing a fix.
  if (pool) {
    await pool.end({ timeout: 5 });
    pool = null;
  }
  if (poolSecond) {
    await poolSecond.end({ timeout: 5 });
    poolSecond = null;
  }
}

/** Postgres roles a Supabase project ships. */
export type PgRole = 'anon' | 'authenticated' | 'service_role' | 'postgres';

/**
 * Run `fn` inside a transaction as `role`, with optional JWT claims visible to
 * `auth.uid()`.
 *
 * `SET LOCAL` scopes both to the transaction, so the role cannot escape into the
 * next test even if `fn` throws. This is the direct analogue of the sibling
 * project's `SET LOCAL ROLE audit_reader` idiom.
 *
 * The transaction is ALWAYS rolled back: these tests probe a boundary, and a
 * probe that leaves rows behind changes the corpus every later assertion runs
 * against.
 */
export async function withRole<T>(
  role: PgRole,
  claims: Record<string, unknown> | null,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
  /**
   * Optional fixture setup, run INSIDE the transaction but BEFORE the role
   * switch -- so it runs with full privileges and is rolled back with everything
   * else. Needed because most negative tests must first create the very rows
   * whose access they are about to deny: `anon` cannot insert a ward_account to
   * then fail to read.
   */
  setup?: (tx: postgres.TransactionSql) => Promise<void>,
): Promise<T> {
  const db = sql();
  const sentinel = Symbol('rollback');
  try {
    return await db.begin(async (tx) => {
      if (setup) await setup(tx);
      await tx.unsafe(`SET LOCAL ROLE ${role}`);
      if (claims) {
        await tx.unsafe(`SET LOCAL request.jwt.claims = '${JSON.stringify(claims).replace(/'/g, "''")}'`);
      }
      const out = await fn(tx);
      // Force a rollback by throwing a value we recognise on the way out.
      throw { [sentinel as unknown as string]: true, out };
    });
  } catch (e) {
    if (e && typeof e === 'object' && 'out' in e && (e as Record<string, unknown>)[sentinel as unknown as string]) {
      return (e as { out: T }).out;
    }
    throw e;
  }
}

/**
 * THE pg_cron JOBS 017, 024 AND 033 SCHEDULE, and the pause both test setups apply
 * (R-2026-09-16-10, R-2026-09-16-11; 024's two by R-2026-09-26-136 DL-2 e).
 *
 * The pause itself lives in ONE place, database/local/pause_scheduled_jobs.sql,
 * which scripts/seed.sh also applies. pauseScheduledJobs() feeds that file to
 * psql on stdin -- psql autocommits its two statements, so the pause is committed
 * before the in-flight wait, which a single postgres.js query could not
 * guarantee. scheduledJobPauseViolations() is the independent check of the
 * result, planted in tests/db/scheduled_jobs_paused.test.ts.
 */
export const SCHEDULED_JOBS = ['openbed_check_withdrawn_facility_accounts', 'openbed_end_overdue_auth_sessions', 'openbed_erase_lapsed_ward_logins', 'openbed_prune_ended_auth_sessions', 'openbed_refresh_lga_rollup', 'openbed_regenerate_snapshot'] as const;

export const PAUSE_SCHEDULED_JOBS_SQL = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'database', 'local', 'pause_scheduled_jobs.sql');

/** Applies database/local/pause_scheduled_jobs.sql with psql. Throws with psql's output on any failure. */
export function pauseScheduledJobs(): void {
  const cmd = `${psqlCommand()} -X -q -v ON_ERROR_STOP=1 < ${JSON.stringify(PAUSE_SCHEDULED_JOBS_SQL)}`;
  try {
    execFileSync('bash', ['-c', cmd], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const err = e as { stderr?: Buffer | string; stdout?: Buffer | string };
    throw new Error(
      `Could not pause the 017, 024 and 033 pg_cron jobs; the run would race them.\n` +
        `  applied: ${PAUSE_SCHEDULED_JOBS_SQL}\n` +
        `  psql said: ${String(err.stderr ?? '').trim() || String(err.stdout ?? '').trim() || String(e)}`,
    );
  }
}

/** Every way the scheduled jobs are not paused, by name. Empty means every one exists and is inactive. */
export async function scheduledJobPauseViolations(q: postgres.Sql | postgres.TransactionSql): Promise<string[]> {
  const rows = await q.unsafe<{ jobname: string; active: boolean }[]>(
    'select jobname, active from cron.job where jobname = any($1) and username = current_user order by jobname',
    [[...SCHEDULED_JOBS]] as never[],
  );
  const out: string[] = [];
  for (const name of SCHEDULED_JOBS) {
    const mine = rows.filter((r) => r.jobname === name);
    if (mine.length === 0) out.push(`${name} is not scheduled`);
    for (const r of mine) if (r.active) out.push(`${name} is active`);
  }
  return out;
}

/** Throws unless every scheduled job is paused. `what` names the run in the message. */
export async function assertScheduledJobsPaused(what: string): Promise<void> {
  const v = await scheduledJobPauseViolations(sql());
  if (v.length > 0) {
    throw new Error(`The 017, 024 and 033 pg_cron jobs are not paused for ${what}: ${v.join('; ')}`);
  }
}

/** Result of an anonymous PostgREST request. */
export interface RestResult {
  status: number;
  body: unknown;
}

/**
 * A REAL anonymous HTTP request through PostgREST, with the published anon key
 * -- the same shape of request a browser makes.
 *
 * This is the leg that a purely in-database test (pgTAP, or psql as `anon`)
 * cannot perform, and it is where the exposed-schemas list is actually enforced:
 * `app` is absent from `[api] schemas` in supabase/config.toml, so PostgREST
 * refuses with PGRST106 before any RLS policy is consulted.
 *
 * @param profile Sets `Accept-Profile`, i.e. asks PostgREST for a named schema.
 *                Used to prove that asking for `app` is refused.
 */
export async function anonRest(
  path: string,
  opts: { profile?: string; method?: string } = {},
): Promise<RestResult> {
  const headers: Record<string, string> = {
    apikey: anonKey(),
    Authorization: `Bearer ${anonKey()}`,
    'Content-Type': 'application/json',
  };
  if (opts.profile) {
    headers[opts.method && opts.method !== 'GET' ? 'Content-Profile' : 'Accept-Profile'] = opts.profile;
  }
  const res = await fetch(`${apiUrl()}/rest/v1/${path}`, {
    method: opts.method ?? 'GET',
    headers,
  });
  let body: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      body = JSON.parse(text);
    } catch {
      body = text;
    }
  }
  return { status: res.status, body };
}

/** PostgREST error code from a failed response body, or null. */
export function restErrorCode(body: unknown): string | null {
  if (body && typeof body === 'object' && 'code' in body) {
    const code = (body as { code: unknown }).code;
    return typeof code === 'string' ? code : null;
  }
  return null;
}

/**
 * The psql invocation to apply a SQL FILE, resolved the same way
 * `scripts/run_migrations.sh` resolves it.
 *
 * Three ways, in precedence order, and the third is why this helper exists: a
 * developer machine may have Docker and no local psql, and the Supabase
 * container carries one. Without the fallback these tests pass in CI (where the
 * workflow installs postgresql-client) and fail on the machine of anyone who
 * followed the README, which is the wrong way round for a guard.
 *
 * Files are fed on STDIN rather than via -f so the containerised form works --
 * the container cannot see a path on the host filesystem.
 */
export function psqlCommand(): string {
  const injected = process.env['OPENBED_PSQL'];
  if (injected) return injected;

  try {
    execFileSync('bash', ['-c', 'command -v psql'], { stdio: 'ignore' });
    return `psql ${JSON.stringify(dbUrl())}`;
  } catch {
    // No local psql. Find the Supabase database container by name rather than
    // hardcoding a project slug.
    const name = execFileSync('bash', ['-c',
      "docker ps --format '{{.Names}}' | grep '^supabase_db_' | head -1"],
      { encoding: 'utf8' }).trim();
    if (!name) {
      throw new Error(
        'No psql on PATH, no OPENBED_PSQL set, and no running supabase_db_* container.\n' +
        '  Start the database with `npm run db:start`, or install postgresql-client.',
      );
    }
    return `docker exec -i ${name} psql -U postgres -d postgres`;
  }
}
