import { describe, expect, test } from 'vitest';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import * as yaml from 'js-yaml';
import { appsWithFunctions, deployableApps, outputDirOf } from './_apps.js';
import { REPO_ROOT, place, withScratch } from './_scratch.js';

/**
 * THE LOCAL STACK'S PORTS HAVE ONE SOURCE, AND NO OLD ONE SURVIVES
 * (R-2026-09-30-224 GW ruling 2; R-2026-09-30-226 GY B for the built output).
 *
 * WHY. The ports moved from the CLI's defaults to 24320-24329. Several scripts carry a DEFAULT that
 * decides which database they connect to, so a site left behind does not fail loudly: it connects to
 * whatever else is listening on the old port, which on a developer's machine is another project's stack.
 *
 * WHAT IS HELD:
 *   1. supabase/config.toml is the source, and each site that restates a port agrees with it, by name;
 *   2. scripts/seed.sh and scripts/run_migrations.sh, RUN with no address given, call psql with the
 *      configured port (a stub psql records the call; nothing is reached);
 *   3. no file of the repository names an old port except the dated records in DATED, by file and count;
 *   4. no built app and no built Functions bundle names an old port, and each bundle that carries a
 *      local API address carries the configured one.
 *
 * THE OTHER HALF OF GY's PERMANENT TEST, that no production header or CSP names a local address, is
 * held by tests/compliance/security_headers.test.ts: "the production rendering names no local host in
 * any header value" and "the built _headers names no local host in any header value". It reads
 * origins.json's localHosts, so it does not depend on the port. Not restated here.
 *
 * NOT ASSERTED HERE, deliberately: that run_migrations.sh and neuter.sh refuse a hosted database. They
 * do not, and never did: run_migrations.sh exists to be pointed at hosted (scripts/seed.sh says so).
 * The refusals that exist are seed.sh's (tests/compliance/seed_local_only.test.ts) and
 * provision_ward_account.mjs's (tests/compliance/provision_ward_account.test.ts).
 *
 * GUARD CLASS (code-pipeline Clause 5): LIVE.
 */

/** Written in two parts so this file is not itself a hit of the scan it makes. */
const OLD_PREFIX = ['54', '32'].join('');
const OLD = new RegExp(`(?<![\\d.])${OLD_PREFIX}\\d(?!\\d)`, 'g');
const read = (p: string): string => readFileSync(join(REPO_ROOT, p), 'utf8');

/** `section.key` -> port. */
function configPorts(toml: string): Record<string, number> {
  const out: Record<string, number> = {};
  let section = '';
  for (const line of toml.split('\n')) {
    const s = /^\[([^\]]+)\]/.exec(line);
    if (s !== null) section = s[1] as string;
    const m = /^(\w*port) = (\d+)/.exec(line);
    if (m !== null) out[`${section}.${m[1] as string}`] = Number(m[2]);
  }
  return out;
}
const PORTS = configPorts(read('supabase/config.toml'));
const API = PORTS['api.port'];
const DB = PORTS['db.port'];

/** Every place outside config.toml that restates a port and is READ BY SOMETHING: how to find it, and what it must be. */
const SITES: { name: string; file: string; at: RegExp; want: 'api' | 'db'; count: number }[] = [
  { name: 'origins.json, both local origins', file: 'packages/origins/origins.json', at: /"local": "http:\/\/127\.0\.0\.1:(\d+)"/g, want: 'api', count: 2 },
  { name: "the Worker's local entry point", file: 'supabase-proxy/dev.js', at: /origin: 'http:\/\/127\.0\.0\.1:(\d+)'/g, want: 'api', count: 1 },
  { name: 'provision_ward_account.mjs LOCAL_API', file: 'scripts/provision_ward_account.mjs', at: /^const LOCAL_API = 'http:\/\/127\.0\.0\.1:(\d+)';$/gm, want: 'api', count: 1 },
  { name: 'provision_ward_account.mjs LOCAL_DB', file: 'scripts/provision_ward_account.mjs', at: /^const LOCAL_DB = '[^']*@127\.0\.0\.1:(\d+)\/postgres';$/gm, want: 'db', count: 1 },
  { name: "neuter.sh's default", file: 'scripts/neuter.sh', at: /\$\{DATABASE_URL:-[^}]*@127\.0\.0\.1:(\d+)\/postgres\}/g, want: 'db', count: 1 },
  { name: "seed.sh's default", file: 'scripts/seed.sh', at: /\$\{DATABASE_URL:-[^}]*@127\.0\.0\.1:(\d+)\/postgres\}/g, want: 'db', count: 1 },
  { name: "run_migrations.sh's default", file: 'scripts/run_migrations.sh', at: /\$\{PGPORT:=(\d+)\}/g, want: 'db', count: 1 },
  { name: "the test suites' LOCAL_DB_URL", file: 'tests/setup/local-keys.ts', at: /^export const LOCAL_DB_URL = '[^']*@127\.0\.0\.1:(\d+)\/postgres';$/gm, want: 'db', count: 1 },
  { name: "the test suites' LOCAL_API_URL", file: 'tests/setup/local-keys.ts', at: /^export const LOCAL_API_URL = 'http:\/\/127\.0\.0\.1:(\d+)';$/gm, want: 'api', count: 1 },
];

function siteViolations(textOf: (file: string) => string): string[] {
  return SITES.flatMap(({ name, file, at, want, count }) => {
    const found = [...textOf(file).matchAll(at)].map((m) => Number(m[1]));
    if (found.length !== count) return [`${name} (${file}): found ${found.length} times, not ${count}`];
    const expected = want === 'api' ? API : DB;
    return found.filter((p) => p !== expected).map((p) => `${name} (${file}) names ${p}; supabase/config.toml says ${expected}`);
  });
}

/** Every DATABASE_URL a CI step sets, as `job: url`. */
function ciDatabaseUrls(): string[] {
  const wf = yaml.load(read('.github/workflows/ci.yml')) as { jobs: Record<string, { env?: Record<string, string>; steps?: { env?: Record<string, string> }[] }> };
  return Object.entries(wf.jobs).flatMap(([job, j]) =>
    [j.env, ...(j.steps ?? []).map((s) => s.env)].flatMap((e) => (e?.['DATABASE_URL'] === undefined ? [] : [`${job}: ${e['DATABASE_URL']}`])));
}

/** Runs a real script with a stub psql first on PATH and only `env` set; returns its first psql call. */
function firstPsqlCall(script: string, env: Record<string, string>, root?: string): string {
  return withScratch((scratch) => {
    const bin = join(scratch, 'bin');
    const log = join(scratch, 'psql.log');
    mkdirSync(bin);
    writeFileSync(join(bin, 'psql'), '#!/bin/sh\necho "psql $*" >> "$STUB_LOG"\ncase "$*" in *-c*|*-tAc*) ;; *) cat > /dev/null ;; esac\nexit 0\n');
    chmodSync(join(bin, 'psql'), 0o755);
    const r = spawnSync('bash', [join(REPO_ROOT, 'scripts', script), ...(root === undefined ? [] : [root])], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: `${bin}:/usr/bin:/bin`, HOME: scratch, STUB_LOG: log, ...env },
    });
    expect(existsSync(log), `${script} never called psql:\n${r.stdout}${r.stderr}`).toBe(true);
    return readFileSync(log, 'utf8').split('\n')[0] as string;
  });
}

/**
 * THE DATED RECORDS THAT KEEP AN OLD PORT, by file and number of occurrences (GW: "Dated records and past run
 * readings keep the old numbers"). Adding one is an edit here, in the same pull request.
 */
const DATED: Record<string, number> = {
  'docs/runbook-admin-deploy.md': 2,
  'docs/runbook-supabase-project-creation.md': 2,
  'docs/runbook-ward-console-deploy.md': 1,
  'scripts/check_local_ports.mjs': 3,
  'scripts/render_headers.mjs': 1,
  'supabase/config.toml': 2,
  'tests/compliance/ci_supabase_start_ports.test.ts': 10,
  'tests/compliance/security_headers.test.ts': 1,
};

/** Occurrences of an old port in each named file under `root`. */
function oldPorts(root: string, files: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const f of files) {
    if (!existsSync(join(root, f))) continue; // deleted in the working tree, still in the index
    const n = [...readFileSync(join(root, f), 'utf8').matchAll(OLD)].length;
    if (n > 0) out[f] = n;
  }
  return out;
}

/** Every file under `dir`, relative to `root`. */
function walk(root: string, dir: string): string[] {
  return readdirSync(join(root, dir), { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => relative(root, join(d.parentPath, d.name)));
}

/** The built directories: each deployable app's output, and each Functions bundle. */
const BUILT = [
  ...deployableApps().map((app) => `apps/${app}/${outputDirOf(app)}`),
  ...appsWithFunctions().map((app) => `apps/${app}/.functions-build`),
];
function builtViolations(root: string, dirs: string[]): string[] {
  if (dirs.length === 0) return ['no built directory was named, so nothing was read'];
  return dirs.flatMap((dir) => {
    const files = existsSync(join(root, dir)) ? walk(root, dir) : [];
    if (files.length === 0) return [`${dir} holds no file: run \`npm run build\` and \`npm run build:functions\` first`];
    return Object.entries(oldPorts(root, files)).map(([f, n]) => `${f} names an old local port ${n} time(s)`);
  });
}

describe('supabase/config.toml is the one source of the local ports', () => {
  test('real sites are accepted: each names the port config.toml names', () => {
    expect([API, DB], 'config.toml names no API or no database port, so nothing would be compared').toEqual([expect.any(Number), expect.any(Number)]);
    expect(siteViolations(read)).toEqual([]);
  });

  test.each(SITES)('plant — $name left on the old port is rejected', ({ name, file, at, want, count }) => {
    const port = String(want === 'api' ? API : DB);
    const old = OLD_PREFIX + port.slice(-1);
    const text = read(file).replace(at, (m) => m.replace(port, old));
    expect(text, 'precondition: the plant changed nothing').not.toBe(read(file));
    const v = siteViolations((f) => (f === file ? text : read(f)));
    expect(v).toEqual(Array.from({ length: count }, () => `${name} (${file}) names ${old}; supabase/config.toml says ${port}`));
  });

  test('anti-vacuity — sites that cannot be found are violations, not agreement', () => {
    expect(siteViolations(() => '')).toHaveLength(SITES.length);
  });

  test('every DATABASE_URL in ci.yml is the configured database port, and there are six', () => {
    const urls = ciDatabaseUrls();
    expect(urls.map((u) => u.split(':')[0]).sort()).toEqual(['db-tests', 'db-tests', 'db-tests', 'golden-path', 'golden-path', 'golden-path']);
    for (const u of urls) expect(u).toContain(`@127.0.0.1:${DB}/postgres`);
  });
});

describe('a script given no address connects to the configured port', () => {
  test('seed.sh with DATABASE_URL unset', () => {
    expect(firstPsqlCall('seed.sh', {})).toContain(`@127.0.0.1:${DB}/postgres`);
  });

  test('run_migrations.sh with only PGPASSWORD set', () => {
    const call = withScratch((root) => {
      place(root, 'database/migrations/001_planted.sql', 'select 1;\n');
      return firstPsqlCall('run_migrations.sh', { PGPASSWORD: 'stub' }, root);
    });
    expect(call).toContain(`psql -h 127.0.0.1 -p ${DB} -U postgres -d postgres`);
  });

  test('positive control — an address that is given is the one used', () => {
    expect(firstPsqlCall('seed.sh', { DATABASE_URL: `postgres${'ql'}://127.0.0.1:7777/postgres` })).toContain('127.0.0.1:7777');
  });
});

describe('no old port survives in the repository', () => {
  const files = execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 1 << 26 }).split('\0').filter((f) => f !== '');

  test('real repository is accepted: only the dated records name one, each as often as recorded', () => {
    expect(oldPorts(REPO_ROOT, files)).toEqual(DATED);
  });

  test.each(['x.sh', 'x.mjs', 'x.ts', 'x.json', 'x.toml', 'x.yml', 'x.md', 'x'])('plant — an old port in a new file %s is found', (name) => {
    withScratch((root) => {
      place(root, name, `url=127.0.0.1:${OLD_PREFIX}2/postgres\n`);
      expect(oldPorts(root, [name])).toEqual({ [name]: 1 });
    });
  });

  test('a coordinate and a longer number are not ports (the ordinary valid input)', () => {
    withScratch((root) => {
      place(root, 'x', `3.6${OLD_PREFIX}2 3.${OLD_PREFIX}2 1${OLD_PREFIX}2 ${OLD_PREFIX}21 24322\n`);
      expect(oldPorts(root, ['x'])).toEqual({});
    });
  });

  test('anti-vacuity — the scan reads the whole repository, the four defaulting scripts included', () => {
    expect(files.length).toBeGreaterThan(300);
    for (const { file } of SITES) expect(files).toContain(file);
    expect(oldPorts(REPO_ROOT, []), 'an empty corpus must not equal the record').not.toEqual(DATED);
  });
});

describe('no built output names an old local port (GY B)', () => {
  test('real built apps and Functions bundle are accepted', () => {
    expect(BUILT.sort()).toEqual([
      'apps/admin/dist', 'apps/public-dashboard/.functions-build', 'apps/public-dashboard/dist', 'apps/ward-console/dist',
    ]);
    expect(builtViolations(REPO_ROOT, BUILT)).toEqual([]);
  });

  // Which bundles carry a local API address is a fact of today's build, pinned by identity: the
  // public dashboard's own pages call its Functions, never the database.
  test('the bundles that carry a local API address carry the configured one', () => {
    const local = /http:\/\/(?:127\.0\.0\.1|localhost):(\d+)/g;
    const found = BUILT.flatMap((dir) => {
      const ports = walk(REPO_ROOT, dir).filter((f) => /\.m?js$/.test(f)).flatMap((f) => [...read(f).matchAll(local)].map((m) => Number(m[1])));
      return ports.length === 0 ? [] : [[dir, [...new Set(ports)]]];
    });
    expect(Object.fromEntries(found)).toEqual({
      'apps/admin/dist': [API], 'apps/public-dashboard/.functions-build': [API], 'apps/ward-console/dist': [API],
    });
  });

  test.each(BUILT)('plant — an old port in %s is rejected', (dir) => {
    withScratch((root) => {
      place(root, `${dir}/assets/index-abc.js`, `const o="http://127.0.0.1:${OLD_PREFIX}1"`);
      expect(builtViolations(root, [dir])).toEqual([`${dir}/assets/index-abc.js names an old local port 1 time(s)`]);
    });
  });

  test('anti-vacuity — a missing or empty build fails, and so does an empty list', () => {
    withScratch((root) => {
      expect(builtViolations(root, BUILT)).toHaveLength(BUILT.length);
      expect(builtViolations(root, BUILT)[0]).toContain('holds no file');
      expect(builtViolations(root, [])).toEqual(['no built directory was named, so nothing was read']);
    });
  });
});
