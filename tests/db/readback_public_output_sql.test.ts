import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { TransactionSql } from 'postgres';
import { withRole } from '../setup/db.js';

/**
 * THE QUERY scripts/readback_public_output.sh RUNS ON HOSTED, RUN HERE AGAINST A REAL
 * SCHEMA (R-2026-09-24-73 BA-2; one query since R-2026-09-30-221 GT, D).
 *
 * tests/compliance/readback_scripts.test.ts proves the comparison over a psql stub, and
 * a stub cannot say whether the SQL notices a change. This file can. It takes the
 * Q_PUBLIC_OUTPUT literal out of the script text, so what runs here is exactly what
 * hosted runs, and makes the changes the query must and must not notice, inside a
 * rolled-back transaction.
 *
 * THE CHANGE THAT MATTERS MOST is a no-op UPDATE of a listed facility. It changes
 * nothing but fires the projection, which moves facility_public.updated_at. That is
 * precisely what 020's backfill claims not to do (-71 B1), so the digest must see it.
 *
 * NOT ASSERTED HERE, deliberately: the hosted answers. This shows only that the query
 * discriminates; what hosted reads is the founder's run.
 */

const SCRIPT = readFileSync(join(import.meta.dirname, '..', '..', 'scripts', 'readback_public_output.sh'), 'utf8');

/** The literal from the script, refused if bash would alter it inside double quotes. */
function query(): string {
  const m = /^Q_PUBLIC_OUTPUT="(.*)"$/m.exec(SCRIPT);
  if (m === null) throw new Error('scripts/readback_public_output.sh carries no Q_PUBLIC_OUTPUT= line');
  expect(m[1], 'the query holds a character bash expands inside double quotes, so hosted would run other SQL than this test').not.toMatch(/[$`"\\](?!n')/);
  return m[1]!;
}
const Q = query();

type Ward = { f: string; c: string; n: string | null };
type Answer = {
  now: number; event: number; event_at: number | null; quiet_event_at: number | null; applied_at: number | null;
  facility_public: string; lga_rollup: string; wards: (Ward & { d: string })[]; events: (Ward & { id: number })[];
};

async function read(tx: TransactionSql): Promise<Answer> {
  const rows = await tx.unsafe(Q);
  expect(rows.length).toBe(1);
  return Object.values(rows[0]!)[0] as Answer;
}

const asPostgres = <T>(fn: (tx: TransactionSql) => Promise<T>): Promise<T> => withRole('postgres', null, fn);
const digests = (a: Answer): Record<string, string> => Object.fromEntries(a.wards.map((w) => [`${w.f}:${w.c}`, w.d]));

/** One report by a ward, as 026's publish path writes it: the row, then the event. */
async function report(tx: TransactionSql, where: 'public' | 'quiet'): Promise<{ facility: string; category: string; id: number }> {
  const [w] = await tx`
    select ws.id, ws.facility_id, ws.category from app.ward_status ws
     where exists (select 1 from public.facility_public p where p.facility_id = ws.facility_id) = ${where === 'public'}
     order by ws.id limit 1`;
  expect(w, `the seed holds no ward of a ${where} facility, so this leg has nothing to move`).toBeDefined();
  await tx`update app.ward_status set bed_count = coalesce(bed_count, 0) + 1, offering = 'OFFERED', version = version + 1 where id = ${w!['id']}`;
  const [e] = await tx`
    insert into app.ward_status_event (ward_status_id, facility_id, category, offering, bed_count, accepting, state, source, version)
    select id, facility_id, category, offering, bed_count, accepting, state, source, version from app.ward_status where id = ${w!['id']} returning id`;
  return { facility: String(w!['facility_id']), category: String(w!['category']), id: Number(e!['id']) };
}

describe('scripts/readback_public_output.sh — its query, against the real schema', () => {
  test('real query is accepted — it answers one row with every part in the shape the reading needs', async () => {
    const a = await asPostgres(read);
    expect(a.facility_public).toMatch(/^[1-9][0-9]*:[0-9a-f]{12}$/);
    expect(a.lga_rollup).toMatch(/^[0-9]+:[0-9a-f]{12}$/);
    expect(a.wards.length, 'the seed projects no ward, so the per-ward legs would be vacuous').toBeGreaterThan(0);
    for (const w of a.wards) expect(w.d).toMatch(/^[0-9a-f]{8}$/);
    expect(Math.abs(a.now - Date.now()), 'now is not epoch milliseconds').toBeLessThan(86_400_000);
    expect(a.applied_at).toBeGreaterThan(0);
  });

  test('plant — a column added to a public table that the query does not name is seen here', async () => {
    const named = (table: string): string[] => {
      const m = new RegExp(`\\(select ([a-z0-9_, ]+) from public\\.${table}\\) t`).exec(Q);
      expect(m, `the query names no columns of ${table}`).not.toBeNull();
      return m![1]!.split(', ').sort();
    };
    const real = (tx: TransactionSql, table: string): Promise<string[]> =>
      tx`select column_name from information_schema.columns where table_schema = 'public' and table_name = ${table}`.then((r) => r.map((x) => String(x['column_name'])).sort());
    await asPostgres(async (tx) => {
      expect(named('facility_public')).toEqual(await real(tx, 'facility_public'));
      expect(named('ward_public')).toEqual(await real(tx, 'ward_public'));
      expect([...named('lga_rollup'), 'updated_at'].sort()).toEqual(await real(tx, 'lga_rollup'));
      await tx`alter table public.ward_public add column planted text`;
      expect(named('ward_public')).not.toEqual(await real(tx, 'ward_public'));
    });
  });

  test('a new column on either table moves no digest, so an apply that adds one does not read STOP', async () => {
    const [was, is] = await asPostgres(async (tx) => {
      const first = await read(tx);
      await tx`alter table public.facility_public add column planted text`;
      await tx`alter table public.ward_public add column planted text`;
      return [first, await read(tx)];
    });
    expect(is.facility_public).toBe(was.facility_public);
    expect(digests(is)).toEqual(digests(was));
  });

  test('plant — a no-op UPDATE of a listed facility fires the projection, and the facility_public digest sees it', async () => {
    const [was, is] = await asPostgres(async (tx) => {
      const [f] = await tx`select facility_id from public.facility_public order by facility_id limit 1`;
      const first = await read(tx);
      const moved = await tx`update app.facility set name = name where id = ${f!['facility_id']} returning id`;
      expect(moved.length, 'the plant updated no facility').toBe(1);
      return [first, await read(tx)];
    });
    expect(was.facility_public.split(':')[0], 'the plant changed the row count, so it does not isolate updated_at').toBe(is.facility_public.split(':')[0]);
    expect(is.facility_public).not.toBe(was.facility_public);
  });

  test('plant — a changed address changes the facility_public digest', async () => {
    const [was, is] = await asPostgres(async (tx) => {
      const first = await read(tx);
      const moved = await tx`update public.facility_public set address = '1 Planted Road' where ctid = (select ctid from public.facility_public limit 1) returning 1`;
      expect(moved.length).toBe(1);
      return [first, await read(tx)];
    });
    expect(is.facility_public).not.toBe(was.facility_public);
  });

  test('plant — a ward row changed with no event moves THAT ward digest only, and no event', async () => {
    const [was, is, key] = await asPostgres(async (tx) => {
      const first = await read(tx);
      const [m] = await tx`update public.ward_public set updated_at = updated_at - interval '1 day' where ctid = (select ctid from public.ward_public limit 1) returning facility_id, category`;
      return [first, await read(tx), `${m!['facility_id']}:${m!['category']}`] as const;
    });
    const changed = Object.keys(digests(is)).filter((k) => digests(is)[k] !== digests(was)[k]);
    expect(changed).toEqual([key]);
    expect(is.event).toBe(was.event);
  });

  test('a ward that reports moves its own digest and carries the new event id under its name', async () => {
    const [was, is, w] = await asPostgres(async (tx) => {
      const first = await read(tx);
      const reported = await report(tx, 'public');
      return [first, await read(tx), reported] as const;
    });
    const key = `${w.facility}:${w.category}`;
    expect(is.event).toBe(w.id);
    expect(is.event).toBeGreaterThan(was.event);
    expect(Object.keys(digests(is)).filter((k) => digests(is)[k] !== digests(was)[k])).toEqual([key]);
    const mine = is.events.filter((e) => `${e.f}:${e.c}` === key);
    expect(mine.map((e) => e.id)).toEqual([w.id]);
    expect(mine[0]!.n, 'a public ward that moved must be nameable').toBeTruthy();
    expect(is.event_at).not.toBeNull();
  });

  test("a quiet facility's report carries no name, and is timed apart from the public ones", async () => {
    const [is, w] = await asPostgres(async (tx) => {
      const reported = await report(tx, 'quiet');
      return [await read(tx), reported] as const;
    });
    expect(is.events.filter((e) => e.f === w.facility && e.c === w.category)).toEqual([{ f: w.facility, c: w.category, n: null, id: w.id }]);
    expect(is.quiet_event_at).toBe(is.event_at);
    expect(is.wards.some((x) => x.f === w.facility), 'a quiet facility has a public ward row').toBe(false);
  });

  test('plant — lga_rollup: a new row and a changed total are seen, and updated_at alone is not', async () => {
    const [afterInsert, afterTouch, afterTotal] = await asPostgres(async (tx) => {
      const first = (await read(tx)).lga_rollup;
      await tx`insert into public.lga_rollup (state, lga, category, facility_count, total_beds) values ('Readback', 'Readback-LGA', 'MATERNITY', 5, 10)`;
      const inserted = (await read(tx)).lga_rollup;
      expect(inserted, 'a new rollup row was not seen').not.toBe(first);
      await tx`update public.lga_rollup set updated_at = updated_at + interval '1 hour' where lga = 'Readback-LGA'`;
      const touched = (await read(tx)).lga_rollup;
      await tx`update public.lga_rollup set total_beds = 11 where lga = 'Readback-LGA'`;
      return [inserted, touched, (await read(tx)).lga_rollup];
    });
    expect(afterTouch, 'the five-minute refresh rewriting updated_at would read as a change').toBe(afterInsert);
    expect(afterTotal, 'a changed total was not seen').not.toBe(afterTouch);
  });
});

/**
 * THE SEAM. The compliance legs feed the comparison a fixture, and the legs above read
 * the query on its own. Here the REAL query's answer and the REAL generator's payload go
 * through the REAL comparison, so a fixture that had drifted from either is caught.
 */
describe('scripts/public_output_reading.mjs — over the real query and the real snapshot', () => {
  const HELPER = join(import.meta.dirname, '..', '..', 'scripts', 'public_output_reading.mjs');

  /** One transaction has one now(), so the clocks are set apart by hand; nothing else is touched. */
  async function reading(tx: TransactionSql, dir: string, minute: number, fingerprint?: string): Promise<{ status: number | null; out: string }> {
    await tx`select app.regenerate_snapshot()`;
    const [snap] = await tx`select payload from public.snapshot_current order by v desc limit 1`;
    const db = await read(tx);
    const at = db.now + minute * 60_000;
    const early = db.now - 86_400_000;
    writeFileSync(join(dir, 'db.json'), JSON.stringify({ ...db, now: at, event_at: early, quiet_event_at: early, applied_at: early }));
    writeFileSync(join(dir, 'body'), JSON.stringify({ ...(snap!['payload'] as object), generated_at: new Date(at).toISOString() }));
    const args = [HELPER, fingerprint === undefined ? 'before' : 'after', join(dir, 'db.json'), join(dir, 'body'), '200', ...(fingerprint === undefined ? [] : [fingerprint])];
    const r = spawnSync(process.execPath, args, { encoding: 'utf8' });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  }

  async function around(change: (tx: TransactionSql) => Promise<unknown>): Promise<{ status: number | null; out: string }> {
    const dir = mkdtempSync(join(tmpdir(), 'public-output-'));
    try {
      return await asPostgres(async (tx) => {
        const was = await reading(tx, dir, 0);
        expect(was.status, was.out).toBe(0);
        const fp = /^FINGERPRINT (\S+)$/m.exec(was.out)?.[1];
        expect(fp, was.out).toBeDefined();
        await change(tx);
        return reading(tx, dir, 10, fp!);
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  test('real answers are accepted — nothing changed, and every seeded ward is compared in both places', async () => {
    const r = await around(async () => {});
    expect(r.status, r.out).toBe(0);
    const n = /ward_public: (\d+) row\(s\) compared/.exec(r.out)?.[1];
    expect(Number(n), r.out).toBeGreaterThan(0);
    expect(r.out).toContain(`  ok     beds.json wards: ${n} row(s) compared, each as it was`);
  });

  test('a ward that really reports is MOVED by name, and the rest pass', async () => {
    const r = await around((tx) => report(tx, 'public'));
    expect(r.status, r.out).toBe(0);
    expect(r.out.match(/^ {2}MOVED {2}/gm)?.length, r.out).toBe(1);
    expect(r.out).not.toContain('not public');
    expect(r.out).toContain('  REPORT lga_rollup: ');
  });

  test('plant — a ward row changed with no report is WRONG in ward_public and in beds.json', async () => {
    const r = await around((tx) => tx`update public.ward_public set updated_at = updated_at - interval '1 day' where ctid = (select ctid from public.ward_public limit 1)`);
    expect(r.status, r.out).toBe(20);
    expect(r.out).toContain('  WRONG  ward_public, ');
    expect(r.out).toContain('  WRONG  beds.json wards, ');
  });

  test('plant — a no-op UPDATE of a listed facility is WRONG in facility_public and in beds.json', async () => {
    const r = await around((tx) => tx`update app.facility set name = name where id = (select facility_id from public.facility_public order by 1 limit 1)`);
    expect(r.status, r.out).toBe(20);
    expect(r.out).toContain('  WRONG  facility_public: ');
    expect(r.out).toContain('  WRONG  beds.json facilities: ');
  });
});
