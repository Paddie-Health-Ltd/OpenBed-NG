import { describe, expect, test } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TransactionSql } from 'postgres';
import { withRole } from '../setup/db.js';

/**
 * MIGRATION 032 REVERSES TO EXACTLY THE 031 STATE AND RE-APPLIES TO EXACTLY ITS OWN
 * (R-2026-09-30-221 GT), in the idiom of tests/db/migration_030_round_trip.test.ts.
 *
 * What the role can reach is tests/db/backup_role.test.ts. This file is about the file: what
 * it adds, that its down removes all of it, and the two things it must do on a database where
 * the role ALREADY EXISTS:
 *   - leave its login and its password alone (the founder sets both by hand after the first
 *     apply, so a second apply that said NOLOGIN would switch the backup off in silence);
 *   - stop if the role holds more than 032 gives.
 *
 * THE STATE COMPARED: the role's attributes and settings; every entry in pg_shdepend that names
 * it, which is every grant and policy it has anywhere in this database; the two policies by
 * definition; every ACL in app, so a grant 032 changed for another role is seen; the ledger row.
 *
 * EVERY LEG RUNS INSIDE ONE ROLLED-BACK TRANSACTION: a role is created and dropped inside a
 * transaction like anything else. Every migration above 032 is reversed first (033 today).
 */

const MIG_DIR = join(import.meta.dirname, '..', '..', 'database', 'migrations');
const LEDGER = '032_backup_role.sql';
const FORWARD = readFileSync(join(MIG_DIR, LEDGER), 'utf8');
const DOWN = readFileSync(join(MIG_DIR, '032_backup_role.down.sql'), 'utf8');
const LATER = readdirSync(MIG_DIR).filter((f) => /^\d{3}_.*\.sql$/.test(f) && !f.endsWith('.down.sql') && f > LEDGER).sort();

const inTx = <T>(fn: (tx: TransactionSql) => Promise<T>): Promise<T> =>
  withRole('postgres', null, async (tx) => {
    for (const f of LATER.slice().reverse()) await tx.unsafe(readFileSync(join(MIG_DIR, f.replace(/\.sql$/, '.down.sql')), 'utf8'));
    return fn(tx);
  });

interface State { role: Record<string, unknown> | null; depends: string[]; policies: string[]; acls: Record<string, string>; ledger: number }

async function state(tx: TransactionSql): Promise<State> {
  const [role] = await tx.unsafe<Record<string, unknown>[]>(
    `select rolcanlogin, rolinherit, rolsuper, rolcreaterole, rolcreatedb, rolreplication, rolbypassrls, rolconnlimit, rolconfig from pg_roles where rolname = 'openbed_backup'`,
  );
  const depends = await tx.unsafe<{ x: string }[]>(
    `select d.deptype::text || ' ' || pg_describe_object(d.classid, d.objid, d.objsubid) as x
       from pg_shdepend d join pg_roles r on r.oid = d.refobjid and d.refclassid = 'pg_authid'::regclass where r.rolname = 'openbed_backup'
         and d.dbid = (select oid from pg_database where datname = current_database()) order by 1`,
  );
  const policies = await tx.unsafe<{ x: string }[]>(
    `select schemaname || '.' || tablename || ' ' || policyname || ' ' || permissive || ' ' || cmd || ' ' || roles::text || ' ' || coalesce(qual, '') as x
       from pg_policies where schemaname = 'app' order by 1`,
  );
  // Without the backup role's own entries, so what is left is everyone else's.
  const acls = await tx.unsafe<{ n: string; a: string }[]>(
    `select c.relname as n, coalesce((select string_agg(x::text, ',' order by x::text) from unnest(c.relacl) x where x::text not like 'openbed_backup=%'), 'default') as a
       from pg_class c where c.relnamespace = 'app'::regnamespace and c.relkind in ('r', 'S')
     union all
     select 'schema app', (select string_agg(x::text, ',' order by x::text) from unnest(nspacl) x where x::text not like 'openbed_backup=%') from pg_namespace where nspname = 'app'`,
  );
  const [l] = await tx.unsafe<{ n: number }[]>(`select count(*)::int as n from app.schema_migrations where filename = '${LEDGER}'`);
  return { role: role ? { ...role } : null, depends: depends.map((r) => r.x), policies: policies.map((r) => r.x), acls: Object.fromEntries(acls.map((r) => [r.n, r.a])), ledger: l?.n ?? -1 };
}

const outcome = async (tx: TransactionSql, text: string): Promise<string> => {
  try {
    await tx.savepoint((sp) => sp.unsafe(text));
    return 'applied';
  } catch (e) {
    return (e as Error).message;
  }
};

describe('migration 032 round trip', () => {
  test('the database starts in the 032 state: the role, twelve grants, two policies and its ledger row', async () => {
    expect(LATER, 'the set of migrations above 032 changed: this file reverses them first, and its own state expectations must be re-read').toEqual([
      // 033 (R-2026-09-30-221 GT) grants the backup role nothing and adds no policy.
      '033_session_limits.sql',
    ]);
    const s = await inTx(state);
    expect(s.role?.rolcanlogin).toBe(false);
    expect(s.depends.filter((d) => d.startsWith('a ')).length, s.depends.join('\n')).toBe(12);
    expect(s.depends.filter((d) => d.startsWith('r ')).length, s.depends.join('\n')).toBe(2);
    expect(s.policies).toEqual([
      'app.facility_agreement openbed_backup_read PERMISSIVE SELECT {openbed_backup} true',
      'app.facility_reporting_approval openbed_backup_read PERMISSIVE SELECT {openbed_backup} true',
    ]);
    expect(s.ledger).toBe(1);
  });

  test('down restores EXACTLY the 031 state — no role, no policy, no grant to it, and every other role’s grants untouched', async () => {
    const [start, after] = await inTx(async (tx) => {
      const a = await state(tx);
      await tx.unsafe(DOWN);
      return [a, await state(tx)];
    });
    expect(after).toEqual({ role: null, depends: [], policies: [], acls: after.acls, ledger: 0 });
    // A GRANT writes out the owner's default entry, and a REVOKE leaves it written: the same privileges, spelled.
    for (const [n, a] of Object.entries(start.acls)) expect([a, 'default'], n).toContain(after.acls[n]);
  });

  test('down twice is a no-op, and up after down restores EXACTLY the 032 state — idempotent over 031 and over itself', async () => {
    const [start, twice, back, again] = await inTx(async (tx) => {
      const a = await state(tx);
      await tx.unsafe(DOWN);
      await tx.unsafe(DOWN);
      const b = await state(tx);
      await tx.unsafe(FORWARD);
      const c = await state(tx);
      await tx.unsafe(FORWARD);
      return [a, b, c, await state(tx)];
    });
    expect(twice.role).toBeNull();
    expect(back).toEqual(start);
    expect(again, 'a second application changed the 032 state').toEqual(start);
  });

  test('re-applied after the founder has allowed the login: the login and the password stay, and the rest is restored', async () => {
    const seen = await inTx(async (tx) => {
      await tx.unsafe(`alter role openbed_backup login password 'planted-not-a-secret' connection limit 50`);
      const pw = async (): Promise<unknown> => (await tx.unsafe(`select rolcanlogin, rolconnlimit from pg_roles where rolname = 'openbed_backup'`))[0];
      const before = await pw();
      await tx.unsafe(FORWARD);
      return { before, after: await pw() };
    });
    expect(seen.before).toEqual({ rolcanlogin: true, rolconnlimit: 50 });
    expect(seen.after).toEqual({ rolcanlogin: true, rolconnlimit: 4 });
    // The hash is in pg_authid, which only a superuser reads. That the file never writes it is read from the file.
    const code = FORWARD.replace(/--.*$/gm, '');
    expect(code).not.toMatch(/password/i);
    expect(code.match(/ALTER ROLE[^;]*;/g)?.join(' ')).not.toMatch(/LOGIN/);
  });

  test('plant — a file that said NOLOGIN on every apply would switch the login off, so the leg above can fail', async () => {
    const planted = FORWARD.replace('ALTER ROLE openbed_backup NOINHERIT CONNECTION LIMIT 4;', 'ALTER ROLE openbed_backup NOLOGIN NOINHERIT CONNECTION LIMIT 4;');
    expect(planted, 'the plant did not land').not.toBe(FORWARD);
    const login = await inTx(async (tx) => {
      await tx.unsafe('alter role openbed_backup login');
      await tx.unsafe(planted);
      return (await tx.unsafe<{ l: boolean }[]>(`select rolcanlogin as l from pg_roles where rolname = 'openbed_backup'`))[0]?.l;
    });
    expect(login).toBe(false);
  });

  test.each([
    ['can bypass row security', 'alter role openbed_backup bypassrls'],
    ['can create roles', 'alter role openbed_backup createrole'],
    ['can create databases', 'alter role openbed_backup createdb'],
    ['is a member of another role', 'grant service_role to openbed_backup'],
  ])('plant — an existing role that %s stops the migration, loudly', async (_n, ddl) => {
    const [clean, planted] = await inTx(async (tx) => {
      const a = await outcome(tx, FORWARD);
      await tx.unsafe(ddl);
      return [a, await outcome(tx, FORWARD)];
    });
    expect(clean, 'the control: the same file over the ordinary role').toBe('applied');
    expect(planted).toBe('BACKUP_ROLE_TOO_POWERFUL');
  });

  test('plant — the down refuses to drop a role that holds a grant it does not know, and names the object', async () => {
    const seen = await inTx(async (tx) => {
      await tx.unsafe('grant select on app.invite to openbed_backup');
      try {
        await tx.savepoint((sp) => sp.unsafe(DOWN));
        return 'dropped';
      } catch (e) {
        return `${(e as Error).message} | ${(e as { detail?: string }).detail}`;
      }
    });
    expect(seen).toContain('cannot be dropped because some objects depend on it');
    expect(seen).toContain('app.invite');
  });
});
