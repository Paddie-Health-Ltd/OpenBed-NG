import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransactionSql } from 'postgres';
import { withRole } from '../setup/db.js';

/**
 * session_job_state, THE KEY 033 ADDS TO app.scheduler_status() (R-2026-09-30-221 GT B, C).
 *
 * The ruling: one failed run does not alarm; three missed or failed runs in a row do; a job that
 * is absent or switched off alarms at once. The database answers in one word, and
 * packages/snapshot/src/health.ts turns anything but RUNNING into the public reason
 * background_job.
 *
 * WHAT IS ASSERTED: the word, case by case, over planted runs of a five-minute job; that a run of
 * ANOTHER job never counts; and THE COST: over 173,662 planted runs (the hosted count the ruling
 * names) the reading touches the newest 200 of them and never the whole history,
 * though nothing has told the planner how large the table is.
 *
 * EVERY TEST RUNS INSIDE A ROLLED-BACK TRANSACTION, and pg_cron cannot see an uncommitted change,
 * so switching the job on here starts nothing.
 *
 * NOT ASSERTED HERE, deliberately: how long the hosted read takes. The rows it can touch are
 * bounded here; the time is the founder's to see on the hosted health endpoint.
 *
 * GUARD CLASS: LIVE.
 */

const JOB = 'openbed_end_overdue_auth_sessions';
const HOSTED_RUNS = 173_662;
const FORWARD = readFileSync(join(import.meta.dirname, '..', '..', 'database', 'migrations', '033_session_limits.sql'), 'utf8');

type Tx = TransactionSql;
type Run = readonly [minutesAgo: number, status: string];

async function runs(tx: Tx, job: string, list: readonly Run[]): Promise<void> {
  for (const [ago, status] of list) {
    const rows = await tx.unsafe(
      `insert into cron.job_run_details (jobid, runid, job_pid, database, username, command, status, return_message, start_time, end_time)
       select j.jobid, (select coalesce(max(runid), 0) + 1 from cron.job_run_details), 1, 'postgres', current_user, 'select 1', $2, '',
              now() - make_interval(secs => $3::float8 * 60), case when $2 in ('succeeded', 'failed') then now() - make_interval(secs => $3::float8 * 60) end
         from cron.job j where j.jobname = $1 and j.username = current_user returning runid`,
      [job, status, ago] as never[],
    );
    if (rows.length !== 1) throw new Error(`the plant did not land: no run was written for ${job}`);
  }
}
const setActive = (tx: Tx, on: boolean): Promise<unknown> =>
  tx.unsafe(`select cron.alter_job(jobid, active := ${on}) from cron.job where jobname = '${JOB}' and username = current_user`);
const state = async (tx: Tx): Promise<unknown> =>
  (await tx.unsafe<{ s: Record<string, unknown> }[]>('select app.scheduler_status() as s'))[0]?.s['session_job_state'];

async function stateAfter(setup: (tx: Tx) => Promise<unknown>): Promise<unknown> {
  return withRole('postgres', null, async (tx) => {
    await tx.unsafe(`delete from cron.job_run_details where jobid in (select jobid from cron.job where jobname = '${JOB}')`);
    await setActive(tx, true);
    await setup(tx);
    return state(tx);
  });
}

describe('session_job_state — one word for the session job', () => {
  test.each<[string, readonly Run[], string]>([
    ['the last run succeeded', [[11, 'succeeded'], [6, 'succeeded'], [1, 'succeeded']], 'RUNNING'],
    ['ONE failed run does not alarm', [[6, 'succeeded'], [1, 'failed']], 'RUNNING'],
    ['two failed runs do not alarm', [[11, 'succeeded'], [6, 'failed'], [1, 'failed']], 'RUNNING'],
    ['two missed runs do not alarm', [[14.9, 'succeeded']], 'RUNNING'],
    ['THREE failed runs in a row alarm', [[16.1, 'succeeded'], [11.1, 'failed'], [6.1, 'failed'], [1.1, 'failed']], 'STOPPED'],
    ['three missed runs alarm', [[16.1, 'succeeded']], 'STOPPED'],
    ['a mix of three missed and failed runs alarms', [[16.1, 'succeeded'], [6.1, 'failed']], 'STOPPED'],
    ['it has recovered: one success after many failures', [[16.1, 'failed'], [11.1, 'failed'], [6.1, 'failed'], [1.1, 'succeeded']], 'RUNNING'],
    ['a run that started and never finished is not a success', [[1, 'running']], 'STOPPED'],
    ['switched on and never run', [], 'STOPPED'],
  ])('plant — %s', async (_name, list, want) => {
    expect(await stateAfter((tx) => runs(tx, JOB, list))).toBe(want);
  });

  test('plant — switched off reads INACTIVE at once, even straight after a run that succeeded', async () => {
    expect(await stateAfter(async (tx) => { await runs(tx, JOB, [[1, 'succeeded']]); await setActive(tx, false); })).toBe('INACTIVE');
  });

  test('plant — no such job reads ABSENT at once', async () => {
    expect(await stateAfter((tx) => tx.unsafe(`select cron.unschedule('${JOB}')`))).toBe('ABSENT');
  });

  test('plant — another job’s success is not this job’s', async () => {
    expect(await stateAfter((tx) => runs(tx, 'openbed_regenerate_snapshot', [[1, 'succeeded']]))).toBe('STOPPED');
  });
});

/** The expression 033 computes the key with, read from the file, so the plan is of the shipped text. */
function expression(text: string): string {
  const m = /'session_job_state', (coalesce\(\([\s\S]*?\), 'ABSENT'\))\);/.exec(text);
  if (m === null) throw new Error("033's session_job_state expression was not found, so no plan was read");
  return m[1] as string;
}
interface Plan { 'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string; 'Actual Rows'?: number; 'Actual Loops'?: number; 'Rows Removed by Filter'?: number; Plans?: Plan[] }

/** Rows of the run history the plan touched, and whether it read the table whole. */
async function cost(tx: Tx, expr: string): Promise<{ rows: number; whole: boolean; ms: number }> {
  const [r] = await tx.unsafe<Record<string, [{ Plan: Plan; 'Execution Time': number }]>[]>(`explain (analyze, format json) select ${expr}`);
  const root = r?.['QUERY PLAN']?.[0];
  if (root === undefined) throw new Error('no plan was returned');
  const out = { rows: 0, whole: false, ms: root['Execution Time'], seen: false };
  const walk = (p: Plan): void => {
    if (p['Relation Name'] === 'job_run_details') {
      out.seen = true;
      out.rows += ((p['Actual Rows'] ?? 0) + (p['Rows Removed by Filter'] ?? 0)) * (p['Actual Loops'] ?? 1);
      if (p['Index Name'] === undefined) out.whole = true;
    }
    for (const c of p.Plans ?? []) walk(c);
  };
  walk(root.Plan);
  if (!out.seen) throw new Error('the plan never touched cron.job_run_details, so it measured nothing');
  return out;
}

describe('what it costs over the hosted history', () => {
  test('over 173,662 runs it reads the newest 200, by the primary key; without its limit it reads far more', async () => {
    const r = await withRole('postgres', null, async (tx) => {
      await setActive(tx, true);
      // The history of a job that has never succeeded: nothing lets the search stop early.
      await tx.unsafe(`delete from cron.job_run_details where jobid = (select jobid from cron.job where jobname = '${JOB}')`);
      await tx.unsafe(
        `insert into cron.job_run_details (jobid, runid, job_pid, database, username, command, status, return_message, start_time, end_time)
         select (select jobid from cron.job where jobname = 'openbed_regenerate_snapshot'), b.m + g, 1, 'postgres', current_user, 'select 1', 'succeeded', '',
                now() - make_interval(mins => ${HOSTED_RUNS} - g), now() - make_interval(mins => ${HOSTED_RUNS} - g)
           from generate_series(1, ${HOSTED_RUNS}) g, (select coalesce(max(runid), 0) as m from cron.job_run_details) b`,
      );
      const [n] = await tx.unsafe<{ n: number }[]>('select count(*)::int as n from cron.job_run_details');
      const expr = expression(FORWARD);
      const open = expr.replace(/LIMIT 200/, '');
      expect(open, 'the plant did not land').not.toBe(expr);
      return { n: n?.n ?? 0, real: await cost(tx, expr), open: await cost(tx, open) };
    });
    expect(r.n).toBeGreaterThanOrEqual(HOSTED_RUNS);
    expect(r.real.whole, 'the run history was read whole').toBe(false);
    expect(r.real.rows).toBe(200);
    expect(r.open.rows, 'the plant does not discriminate: the limit is not what bounds the read').toBeGreaterThan(HOSTED_RUNS / 2);
    console.log(`session_job_state over ${r.n} runs: ${r.real.rows} rows read, ${r.real.ms} ms; without its limit ${r.open.rows} rows, ${r.open.ms} ms`);
  });

  test('anti-vacuity — a file without the expression fails rather than passing', () => {
    expect(() => expression('')).toThrow('was not found, so no plan was read');
  });
});
