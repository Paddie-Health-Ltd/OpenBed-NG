import { describe, expect, test } from 'vitest';
import type { TransactionSql } from 'postgres';
import { sql } from '../setup/db.js';
import FIXTURE from '../../packages/fixtures/backup-classification.json';

/**
 * GUARD: WHAT THE OFF-SITE BACKUP CARRIES, AND WHAT ITS ROLE CAN REACH (migration 032;
 * R-2026-09-30-220 GS, -221 GT).
 *
 * packages/fixtures/backup-classification.json lists EVERY table and column of `app` and
 * `public` with a class. This file holds that list to the live catalogue in both
 * directions, and holds the role openbed_backup to that list:
 *   - what the role can read, across every schema of the database, is exactly the backed_up
 *     tables and their three identity sequences, and it holds no other privilege;
 *   - acting AS the role, each of those reads and every other table refuses;
 *   - a table with row level security on carries exactly the policy that lets the role see
 *     every row, and nothing that narrows it.
 *
 * WHY THE POLICY HAS ITS OWN LEGS. With row security on and no policy for the role, a read
 * does not fail. It returns NO ROWS, pg_dump exits 0, and a count taken by the same role
 * agrees with the empty dump. Observed 2026-12-26, and planted below.
 *
 * WHY THE CLASSIFICATION IS COMPARED BOTH WAYS. A new column on a backed-up table is carried
 * the night it is applied. Listing it is the moment someone decides that it may be.
 *
 * CLASS: LIVE for the role, the grants, the policies and the list. The nightly job that
 * reads this fixture is not in this repository.
 *
 * NOT ASSERTED HERE, deliberately:
 *   - THE HOSTED ROLE. Hosted has schemas the local stack does not, so its reach is read
 *     there after the apply (docs/runbook-supabase-project-creation.md, "032's apply").
 *   - A DUMP BY pg_dump. It needs the role to log in, and this suite must not leave a login
 *     behind. Run by hand for the pull request that adds 032; the nightly job repeats it.
 *   - THAT NOTHING OUTSIDE THE DATABASE WRITES AN excluded_empty TABLE. `app` is not exposed,
 *     so a writer is a database function or someone with the owner's password; only the
 *     first is readable here.
 *   - THAT A free_text COLUMN HOLDS NO NAME. Nothing can.
 */

type Class = keyof typeof FIXTURE.classes;
interface Entry { class: string; why: string; columns: string[] | Record<string, string> }
const TABLES = FIXTURE.tables as unknown as Record<string, Entry>;
const ofClass = (c: Class): string[] => Object.entries(TABLES).filter(([, e]) => e.class === c).map(([t]) => t).sort();
const columnsOf = (e: Entry): string[] => (Array.isArray(e.columns) ? e.columns : Object.keys(e.columns));
const BACKED_UP = ofClass('backed_up');
const SEQUENCES = Object.keys(FIXTURE.sequences).sort();
const ROLE = 'openbed_backup';

const ROLLBACK = Symbol('rollback');
/** Runs in a transaction that is always rolled back. */
async function inTx<T>(fn: (tx: TransactionSql) => Promise<T>): Promise<T> {
  let out: { v: T } | null = null;
  await sql()
    .begin(async (tx) => {
      out = { v: await fn(tx) };
      throw ROLLBACK;
    })
    .catch((e: unknown) => {
      if (e !== ROLLBACK) throw e;
    });
  return (out as unknown as { v: T }).v;
}

/**
 * Become the role. The local postgres is not a superuser, and creating a role gives its creator
 * the right to grant it but not to act as it, so the transaction grants itself that first.
 */
async function become(tx: TransactionSql): Promise<void> {
  await tx.unsafe(`grant ${ROLE} to current_user with set true, inherit false`);
  await tx.unsafe(`set local role ${ROLE}`);
}

/** The error code of a statement run as the role, or 'ok'. */
async function code(tx: TransactionSql, statement: string): Promise<string> {
  try {
    await tx.savepoint((sp) => sp.unsafe(statement));
    return 'ok';
  } catch (e) {
    return (e as { code?: string }).code ?? String(e);
  }
}

// --- the checks. Each returns the violations, and reads through the transaction it is given,
// so a plant and the real leg run the same code.

async function classificationViolations(tx: TransactionSql, tables: Record<string, Entry>): Promise<string[]> {
  const rows = await tx.unsafe<{ t: string; c: string }[]>(
    `select n.nspname || '.' || c.relname as t, a.attname as c
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where n.nspname in ('app', 'public') and c.relkind in ('r', 'p', 'v', 'm', 'f')`,
  );
  const live = new Map<string, Set<string>>();
  for (const r of rows) live.set(r.t, (live.get(r.t) ?? new Set()).add(r.c));
  const out: string[] = [];
  if (live.size === 0) out.push('the catalogue read found no table: the check is vacuous');
  if (Object.keys(tables).length === 0) out.push('the classification lists no table: the check is vacuous');
  for (const [t, cols] of live) {
    const e = tables[t];
    if (!e) out.push(`${t} is not classified: decide whether the backup carries it`);
    else for (const c of cols) if (!columnsOf(e).includes(c)) out.push(`${t}.${c} is not classified: decide whether the backup carries it`);
  }
  for (const [t, e] of Object.entries(tables)) {
    if (!live.has(t)) out.push(`${t} is classified and does not exist`);
    else for (const c of columnsOf(e)) if (!live.get(t)?.has(c)) out.push(`${t}.${c} is classified and does not exist`);
  }
  return out;
}

/** Everything the role can do to a relation, in every schema it can enter, outside the system catalogues. */
async function reach(tx: TransactionSql): Promise<string[]> {
  const rows = await tx.unsafe<{ x: string }[]>(
    `with rel as (
       select c.oid, c.relkind, n.nspname || '.' || c.relname as name
         from pg_class c join pg_namespace n on n.oid = c.relnamespace
        where n.nspname not in ('pg_catalog', 'information_schema') and n.nspname !~ '^pg_(toast|temp)'
          and c.relkind in ('r', 'p', 'v', 'm', 'f', 'S') and has_schema_privilege('${ROLE}', n.oid, 'USAGE'))
     select p || ' ' || name as x from rel, unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) p
      where relkind <> 'S' and (has_table_privilege('${ROLE}', oid, p)
             or (p in ('SELECT', 'INSERT', 'UPDATE', 'REFERENCES') and has_any_column_privilege('${ROLE}', oid, p)))
     union all
     select p || ' ' || name from rel, unnest(array['SELECT', 'USAGE', 'UPDATE']) p
      where relkind = 'S' and has_sequence_privilege('${ROLE}', oid, p)
     order by 1`,
  );
  return rows.map((r) => r.x);
}

/** Every backed-up table shows the role all of its rows: no row security, or exactly the one policy. */
async function policyViolations(tx: TransactionSql, tables: string[]): Promise<string[]> {
  if (tables.length === 0) return ['no backed-up table to check: the check is vacuous'];
  const out: string[] = [];
  for (const t of tables) {
    const [r] = await tx.unsafe<{ rls: boolean; pol: { name: string; permissive: boolean; cmd: string; roles: string[]; qual: string }[] }[]>(
      `select c.relrowsecurity as rls,
              coalesce((select json_agg(json_build_object('name', p.polname, 'permissive', p.polpermissive, 'cmd', p.polcmd,
                        'roles', (select array_agg(case when r = 0 then 'PUBLIC' else pg_get_userbyid(r)::text end) from unnest(p.polroles) r),
                        'qual', pg_get_expr(p.polqual, p.polrelid)) order by p.polname)
                 from pg_policy p where p.polrelid = c.oid), '[]'::json) as pol
         from pg_class c where c.oid = to_regclass($1)`,
      [t] as never[],
    );
    if (!r) { out.push(`${t} does not exist`); continue; }
    if (!r.rls) continue;
    const mine = r.pol.filter((p) => p.permissive && p.roles.length === 1 && p.roles[0] === ROLE && p.cmd === 'r' && p.qual === 'true');
    if (mine.length !== 1) out.push(`${t} has row security on and not exactly one policy showing ${ROLE} every row: the dump would silently hold fewer rows`);
    for (const p of r.pol.filter((q) => !q.permissive)) out.push(`${t} carries the restrictive policy ${p.name}: it can hide rows from the dump`);
  }
  return out;
}

async function writersOfEmptyTables(tx: TransactionSql): Promise<string[]> {
  const out: string[] = [];
  for (const t of ofClass('excluded_empty')) {
    const rows = await tx.unsafe<{ f: string }[]>(
      `select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname in ('app', 'public')
          and p.prosrc ~* ('(insert\\s+into|update(\\s+only)?|merge\\s+into)\\s+"?' || replace($1, '.', '"?\\s*\\.\\s*"?') || '\\y')`,
      [t] as never[],
    );
    for (const r of rows) out.push(`${r.f} writes to ${t}, which the backup leaves out because nothing writes it: decide its class again`);
  }
  return out;
}

describe('the classification: every table and column is decided', () => {
  test('real catalogue is accepted: every table and column of app and public is classified, and none is listed that is gone', async () => {
    expect(await inTx((tx) => classificationViolations(tx, TABLES))).toEqual([]);
  });

  test('the fixture is well formed: known classes and kinds, a reason each, and a kind for every backed-up column', () => {
    expect(BACKED_UP.length).toBe(8);
    const seen = new Set<string>();
    for (const [t, e] of Object.entries(TABLES)) {
      expect(Object.keys(FIXTURE.classes), `${t} has the unknown class ${e.class}`).toContain(e.class);
      seen.add(e.class);
      expect(e.why.length, `${t} has no reason`).toBeGreaterThan(10);
      expect(Array.isArray(e.columns), `${t}: kinds are given for a backed-up table, and only for one`).toBe(e.class !== 'backed_up');
      if (!Array.isArray(e.columns)) for (const [c, k] of Object.entries(e.columns)) expect(Object.keys(FIXTURE.column_kinds), `${t}.${c}`).toContain(k);
    }
    expect([...seen].sort(), 'a class that no table has').toEqual(Object.keys(FIXTURE.classes).sort());
    for (const t of Object.values(FIXTURE.sequences)) expect(BACKED_UP).toContain(t);
  });

  test('every sequence behind a backed-up table is listed, and no other', async () => {
    const rows = await sql().unsafe<{ s: string; t: string }[]>(
      `select s.oid::regclass::text as s, d.refobjid::regclass::text as t from pg_class s join pg_depend d on d.objid = s.oid and d.deptype in ('a', 'i')
         and d.classid = 'pg_class'::regclass and d.refclassid = 'pg_class'::regclass where s.relkind = 'S' and d.refobjid = any($1::text[]::regclass[]) order by 1`,
      [BACKED_UP] as never[],
    );
    expect(Object.fromEntries(rows.map((r) => [r.s, r.t]))).toEqual(FIXTURE.sequences);
  });

  test('plant — a new column on a backed-up table, unlisted, is rejected by name', async () => {
    const v = await inTx(async (tx) => {
      await tx.unsafe('alter table app.facility add column planted_note text');
      return classificationViolations(tx, TABLES);
    });
    expect(v).toEqual(['app.facility.planted_note is not classified: decide whether the backup carries it']);
  });

  test('plant — a new table, unlisted, is rejected by name', async () => {
    const v = await inTx(async (tx) => {
      await tx.unsafe('create table app.planted (id int)');
      return classificationViolations(tx, TABLES);
    });
    expect(v).toEqual(['app.planted is not classified: decide whether the backup carries it']);
  });

  test('plant — a listed column that no longer exists is rejected by name', async () => {
    const v = await inTx(async (tx) => {
      await tx.unsafe('alter table app.challenge drop column admin_note');
      return classificationViolations(tx, TABLES);
    });
    expect(v).toEqual(['app.challenge.admin_note is classified and does not exist']);
  });

  test('anti-vacuity — an empty classification fails', async () => {
    const v = await inTx((tx) => classificationViolations(tx, {}));
    expect(v).toContain('the classification lists no table: the check is vacuous');
    expect(v.length).toBeGreaterThan(BACKED_UP.length);
  });
});

describe('the empty tables: left out because nothing writes them', () => {
  test('no database function writes to an excluded_empty table, and each is empty', async () => {
    expect(ofClass('excluded_empty').length).toBe(6);
    expect(await inTx(writersOfEmptyTables)).toEqual([]);
    for (const t of ofClass('excluded_empty')) {
      const [r] = await sql().unsafe<{ n: number }[]>(`select count(*)::int as n from ${t}`);
      expect(r?.n, `${t} holds rows after the migrations and the seed`).toBe(0);
    }
  });

  test('plant — the first function that writes to one is rejected, naming both', async () => {
    const v = await inTx(async (tx) => {
      await tx.unsafe(`create function app.planted_writer() returns void language sql as $f$ insert into app.device (id, ward_account_id, token_hash) values (null, null, null) $f$`);
      return writersOfEmptyTables(tx);
    });
    expect(v).toEqual(['app.planted_writer() writes to app.device, which the backup leaves out because nothing writes it: decide its class again']);
  });

  test('control — the same read does see a writer of a table that has one', async () => {
    const [r] = await sql().unsafe<{ n: number }[]>(`select count(*)::int as n from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname in ('app','public') and p.prosrc ~* '(insert\\s+into)\\s+app\\.audit_log\\y'`);
    expect(r?.n).toBeGreaterThan(5);
  });
});

describe('the role openbed_backup', () => {
  test('it cannot log in, inherit, create, replicate or bypass row security, and is read-only by default', async () => {
    const [r] = await sql().unsafe<Record<string, unknown>[]>(
      `select rolcanlogin, rolinherit, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls, rolconnlimit, rolconfig from pg_roles where rolname = '${ROLE}'`,
    );
    expect(r, `the role ${ROLE} does not exist`).toBeDefined();
    expect({ ...r }).toEqual({
      rolcanlogin: false, rolinherit: false, rolsuper: false, rolcreaterole: false, rolcreatedb: false,
      rolreplication: false, rolbypassrls: false, rolconnlimit: 4, rolconfig: ['default_transaction_read_only=on'],
    });
  });

  test('it is a member of no role, and nobody can act as it or inherit from it', async () => {
    const up = await sql().unsafe<{ r: string }[]>(`select roleid::regrole::text as r from pg_auth_members where member = '${ROLE}'::regrole`);
    expect(up.map((x) => x.r), 'a membership would bring that role’s privileges').toEqual([]);
    const down = await sql().unsafe<{ m: string }[]>(`select member::regrole::text as m from pg_auth_members where roleid = '${ROLE}'::regrole and (inherit_option or set_option)`);
    expect(down.map((x) => x.m)).toEqual([]);
  });

  test('its whole reach, in every schema, is SELECT on the backed-up tables and their sequences, and nothing else', async () => {
    expect(await inTx(reach)).toEqual([...BACKED_UP, ...SEQUENCES].map((t) => `SELECT ${t}`).sort());
  });

  test('it can execute no function outside pg_catalog, and create nothing in any schema', async () => {
    const fns = await sql().unsafe<{ f: string }[]>(
      `select p.oid::regprocedure::text as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname not in ('pg_catalog', 'information_schema') and has_schema_privilege('${ROLE}', n.oid, 'USAGE') and has_function_privilege('${ROLE}', p.oid, 'EXECUTE')`,
    );
    expect(fns.map((x) => x.f)).toEqual([]);
    const schemas = await sql().unsafe<{ s: string }[]>(`select nspname as s from pg_namespace where has_schema_privilege('${ROLE}', oid, 'CREATE') and nspname !~ '^pg_temp'`);
    expect(schemas.map((x) => x.s)).toEqual([]);
  });

  test('plant — a grant made by mistake on a contact column is seen by the reach read', async () => {
    const x = await inTx(async (tx) => {
      await tx.unsafe(`grant select (email) on app.facility_contact to ${ROLE}`);
      return reach(tx);
    });
    expect(x).toContain('SELECT app.facility_contact');
  });

  test('plant — a grant to PUBLIC on an excluded table reaches the role and is seen', async () => {
    const x = await inTx(async (tx) => {
      await tx.unsafe('grant select on app.invite to public');
      return reach(tx);
    });
    expect(x).toContain('SELECT app.invite');
  });
});

describe('acting as openbed_backup', () => {
  test('it reads every row of all eight tables, the two behind row security included, and the three sequences', async () => {
    const [owner, role] = await inTx(async (tx) => {
      await tx.unsafe(`insert into app.facility_reporting_approval (facility_id, model, approved_on, agreement_version)
                       select id, 'WARD', current_date, 'planted-1' from app.facility limit 1`);
      await tx.unsafe(`insert into app.facility_agreement (facility_id, accepted_on, version)
                       select id, current_date, 'planted-1' from app.facility on conflict do nothing`);
      const count = async (): Promise<Record<string, number>> => {
        const o: Record<string, number> = {};
        for (const t of BACKED_UP) o[t] = (await tx.unsafe<{ n: number }[]>(`select count(*)::int as n from ${t}`))[0]?.n ?? -1;
        return o;
      };
      const a = await count();
      await become(tx);
      for (const s of SEQUENCES) await tx.unsafe(`select last_value from ${s}`);
      return [a, await count()];
    });
    expect(role).toEqual(owner);
    for (const t of ['app.facility', 'app.facility_agreement', 'app.facility_reporting_approval', 'app.ward_status', 'app.schema_migrations'])
      expect(owner[t], `${t} is empty, so reading it proves nothing`).toBeGreaterThan(0);
  });

  test('it is refused, 42501, on every other table of app and public, and on every table of auth', async () => {
    const auth = (await sql().unsafe<{ t: string }[]>(`select 'auth.' || quote_ident(tablename) as t from pg_tables where schemaname = 'auth'`)).map((r) => r.t);
    expect(auth).toEqual(expect.arrayContaining(['auth.users', 'auth.sessions', 'auth.identities', 'auth.refresh_tokens']));
    const others = Object.keys(TABLES).filter((t) => !BACKED_UP.includes(t));
    expect(others.length).toBe(14);
    const seen = await inTx(async (tx) => {
      await become(tx);
      const o: Record<string, string> = {};
      for (const t of [...others, ...auth]) o[t] = await code(tx, `select * from ${t} limit 1`);
      return o;
    });
    expect(Object.entries(seen).filter(([, c]) => c !== '42501')).toEqual([]);
  });

  test('it is refused every write to every backed-up table by its privileges, not only by its read-only default', async () => {
    const seen = await inTx(async (tx) => {
      await become(tx);
      const o: Record<string, string> = {};
      for (const t of BACKED_UP) {
        // The LAST column: the first can be an identity, which refuses an UPDATE before privileges are read (428C9).
        const c = Object.keys(TABLES[t]?.columns ?? {}).at(-1);
        o[`insert ${t}`] = await code(tx, `insert into ${t} default values`);
        o[`update ${t}`] = await code(tx, `update ${t} set ${c} = ${c}`);
        o[`delete ${t}`] = await code(tx, `delete from ${t}`);
        o[`truncate ${t}`] = await code(tx, `truncate ${t}`);
      }
      return o;
    });
    expect(Object.keys(seen).length).toBe(32);
    // 42501 is insufficient_privilege. A read-only refusal would be 25006, and SET ROLE does not apply the default.
    expect(Object.entries(seen).filter(([, c]) => c !== '42501')).toEqual([]);
  });

  test('it is refused an operator function and the ward publish function', async () => {
    const seen = await inTx(async (tx) => {
      await become(tx);
      return [await code(tx, 'select * from public.operator_register()'), await code(tx, 'select app.regenerate_snapshot()'), await code(tx, 'select app.prune_ended_auth_sessions()')];
    });
    expect(seen).toEqual(['42501', '42501', '42501']);
  });
});

describe('the policies: a table must never dump short in silence', () => {
  test('real tables are accepted: each has no row security, or exactly the one policy', async () => {
    const withRls = await sql().unsafe<{ t: string }[]>(`select oid::regclass::text as t from pg_class where relrowsecurity and oid = any($1::text[]::regclass[]) order by 1`, [BACKED_UP] as never[]);
    expect(withRls.map((r) => r.t), 'the tables this check is for').toEqual(['app.facility_agreement', 'app.facility_reporting_approval']);
    expect(await inTx((tx) => policyViolations(tx, BACKED_UP))).toEqual([]);
  });

  test('plant — the policy dropped: the role reads NO ROWS and no error, and the check rejects it', async () => {
    const [rows, v] = await inTx(async (tx) => {
      await tx.unsafe(`insert into app.facility_agreement (facility_id, accepted_on, version) select id, current_date, 'planted-1' from app.facility on conflict do nothing`);
      await tx.unsafe('drop policy openbed_backup_read on app.facility_agreement');
      const violations = await policyViolations(tx, BACKED_UP);
      await become(tx);
      return [(await tx.unsafe<{ n: number }[]>('select count(*)::int as n from app.facility_agreement'))[0]?.n, violations] as const;
    });
    expect(rows, 'the silent case: a missing policy is an empty table, not a refusal').toBe(0);
    expect(v.join('\n')).toContain('app.facility_agreement has row security on and not exactly one policy');
  });

  test.each([
    ['row security switched on with no policy', 'alter table app.facility enable row level security', 'app.facility has row security on'],
    ['a policy narrowed to some rows', `drop policy openbed_backup_read on app.facility_agreement; create policy openbed_backup_read on app.facility_agreement for select to ${ROLE} using (withdrawn_on is null)`, 'app.facility_agreement has row security on and not exactly one policy'],
    ['a restrictive policy added beside it', `create policy planted on app.facility_agreement as restrictive for select to ${ROLE} using (withdrawn_on is null)`, 'app.facility_agreement carries the restrictive policy planted'],
  ])('plant — %s is rejected', async (_n, ddl, message) => {
    const v = await inTx(async (tx) => {
      await tx.unsafe(ddl);
      return policyViolations(tx, BACKED_UP);
    });
    expect(v.length).toBe(1);
    expect(v[0]).toContain(message);
  });

  test('anti-vacuity — no table to check fails', async () => {
    expect(await inTx((tx) => policyViolations(tx, []))).toEqual(['no backed-up table to check: the check is vacuous']);
  });
});
