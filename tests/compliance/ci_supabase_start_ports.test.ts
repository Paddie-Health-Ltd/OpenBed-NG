import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import * as yaml from 'js-yaml';
import { REPO_ROOT, place, withScratch } from './_scratch.js';

/**
 * EVERY `supabase start` IN CI IS PRECEDED BY A PORT CHECK AND FOLLOWED BY A DIAGNOSTIC
 * (R-2026-09-30-224 GW ruling 2, which supersedes the reservation of R-2026-09-30-206 GF).
 *
 * WHY THE CONTROL EXISTS. `supabase start` failed on a port between 54320 and 54329 in about 1 job in
 * 100. GF took those ports out of the kernel's ephemeral range before the start and named its own
 * falsification: a recurrence with the reservation in force. It recurred on 2026-12-27 (run
 * 52043621536), and the diagnostic GF added named the holder: the runner's own agent, connected to
 * GitHub from 54322 before the reservation ran. So the ports moved below the range, and the step
 * before the start now reads the range from the kernel of the runner that is about to bind them.
 *
 * WHAT IS HELD, parsed with js-yaml from .github/workflows/ci.yml and keyed off job names:
 *   - the jobs that run `supabase start` are exactly db-tests and golden-path, by identity, each
 *     with exactly one start, and the start step is the bare command, with no retry wrapped round it;
 *   - the step IMMEDIATELY BEFORE each start is the bare `node scripts/check_local_ports.mjs`, with no
 *     condition and no continue-on-error;
 *   - the step IMMEDIATELY AFTER each start runs `if: failure()`, prints the sockets on the ports of
 *     supabase/config.toml with their processes (ss -ltnap) and the containers (docker ps -a), and
 *     holds no retry, stop, sleep, ignore-health-check or `|| true`;
 *   - the reservation is gone: no step writes a kernel setting;
 *   - scripts/check_local_ports.mjs ITSELF: over the real config and THIS machine's kernel, and over
 *     planted configs and planted ranges.
 *
 * GUARD CLASS (code-pipeline Clause 5): LIVE. Both starts exist now and the checker runs over the
 * real workflow.
 *
 * NOT ASSERTED HERE, deliberately: that this suite's machine has the floor of the runner that starts
 * the stack. compliance-tests is another runner, and a Mac's range starts at 49152. The step in each
 * starting job is what reads the right kernel; its output in that job's log is the evidence.
 *
 * NOT ASSERTED HERE, deliberately: that the ports are free. A program can still bind one by name.
 *
 * Template: the provenance section of tests/compliance/ci_required_checks_not_paths_filtered.test.ts.
 */

interface Step {
  name?: string;
  if?: string;
  run?: string;
  uses?: string;
  'continue-on-error'?: boolean;
}
interface Job {
  steps?: Step[];
}
interface Workflow {
  jobs: Record<string, Job>;
}

const CI_PATH = join(REPO_ROOT, '.github', 'workflows', 'ci.yml');
const CONFIG_PATH = join(REPO_ROOT, 'supabase', 'config.toml');
const raw = readFileSync(CI_PATH, 'utf8');
const ci = yaml.load(raw) as Workflow;
const configToml = readFileSync(CONFIG_PATH, 'utf8');

const CHECK = join(REPO_ROOT, 'scripts', 'check_local_ports.mjs');
const CHECK_RUN = 'node scripts/check_local_ports.mjs';
const DIAGNOSED = '24320-24329';
const DIAGNOSED_AWK = '/:2432[0-9]$/';
/** Checked-in on purpose (test-conventions section 3): the set decays loudly when a job is added or renamed. */
const START_JOBS = ['db-tests', 'golden-path'];
const START_RUN = 'npx supabase start';
const FORBIDDEN_AFTER = [/\bsupabase\s+(stop|start)\b/, /--ignore-health-check/, /\bretry\b/i, /\bsleep\b/, /\|\|\s*true\b/];

const isStart = (s: Step): boolean => /\bsupabase\s+start\b/.test(s.run ?? '');

export function startViolations(wf: Workflow): string[] {
  const out: string[] = [];
  const found: string[] = [];
  for (const [name, job] of Object.entries(wf.jobs ?? {})) {
    const steps = job.steps ?? [];
    const starts = steps.map((s, i) => ({ s, i })).filter(({ s }) => isStart(s));
    if (starts.length === 0) continue;
    found.push(name);
    if (starts.length !== 1) out.push(`${name}: ${starts.length} steps run supabase start; exactly one is required`);
    for (const { s: start, i } of starts) {
      if ((start.run ?? '').trim() !== START_RUN) out.push(`${name}: the start step is not the bare "${START_RUN}": ${JSON.stringify(start.run)}`);
      if (start['continue-on-error'] === true) out.push(`${name}: the start step has continue-on-error`);

      const before = steps[i - 1];
      if (before === undefined) out.push(`${name}: no step precedes supabase start`);
      else {
        if ((before.run ?? '').trim() !== CHECK_RUN) out.push(`${name}: the step before supabase start is not the bare "${CHECK_RUN}"`);
        if (before['continue-on-error'] === true) out.push(`${name}: the port check has continue-on-error`);
        if (before.if !== undefined) out.push(`${name}: the port check is conditional (if: ${before.if}); it must always run`);
      }
      if (steps.some((s) => /\bsysctl\s+-w\b/.test(s.run ?? ''))) out.push(`${name}: a step writes a kernel setting; the reservation is retired`);

      const after = steps[i + 1];
      const arun = after?.run ?? '';
      if (after === undefined) out.push(`${name}: no step follows supabase start`);
      else {
        if ((after.if ?? '').trim() !== 'failure()') out.push(`${name}: the diagnostic step after supabase start does not run if: failure() (reads ${JSON.stringify(after.if)})`);
        if (!arun.includes('ss -ltnap')) out.push(`${name}: the diagnostic step does not run ss -ltnap`);
        if (!arun.includes('docker ps -a')) out.push(`${name}: the diagnostic step does not run docker ps -a`);
        if (!arun.includes(DIAGNOSED) || !arun.includes(DIAGNOSED_AWK)) out.push(`${name}: the diagnostic step does not look at ${DIAGNOSED}`);
        for (const bad of FORBIDDEN_AFTER) {
          if (bad.test(arun)) out.push(`${name}: the diagnostic step holds ${bad}, which retries, tears down or hides the failure`);
        }
        if (after['continue-on-error'] === true) out.push(`${name}: the diagnostic step has continue-on-error`);
      }
    }
  }
  if (JSON.stringify([...found].sort()) !== JSON.stringify([...START_JOBS].sort())) {
    out.push(`the jobs that run supabase start are [${found.join(', ')}], not exactly [${START_JOBS.join(', ')}]`);
  }
  return out;
}

/** Runs the real script over a planted config.toml and, when given, a planted range file. */
function check(root: string, rangeFile?: string): { status: number | null; out: string } {
  const r = spawnSync('node', [CHECK, root, ...(rangeFile === undefined ? [] : [rangeFile])], { encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
}
/** Linux's default, in the form /proc gives it. */
const LINUX = '32768\t60999\n';
function checkPlanted(toml: string, range: string): { status: number | null; out: string } {
  return withScratch((root) => {
    place(root, 'supabase/config.toml', toml);
    place(root, 'range', range);
    return check(root, join(root, 'range'));
  });
}

describe('ci.yml: every supabase start is checked before and diagnosed after (GF, GW)', () => {
  /**
   * A PLANT PROVES NOTHING AGAINST A WORKFLOW THAT IS ALREADY DIRTY: it would be "rejected" for the
   * defects the real file has. Every plant below starts from a workflow this refuses to build
   * unless the real one is clean. Found by the red-first run, where ten plants passed against the
   * unmodified workflow for exactly that reason.
   */
  const requireCleanBase = (): void => {
    expect(startViolations(ci), 'precondition: the real workflow is not clean, so a plant proves nothing').toEqual([]);
  };
  /** The real workflow with one textual change; the plant is confirmed to have landed. */
  function planted(from: string, to: string, count: number): Workflow {
    requireCleanBase();
    const parts = raw.split(from);
    expect(parts.length - 1, `the plant's anchor was found ${parts.length - 1} times, not ${count}: ${from}`).toBe(count);
    return yaml.load(parts.join(to)) as Workflow;
  }
  /** The real workflow, parsed fresh, for a structural plant. */
  const fresh = (): Workflow => {
    requireCleanBase();
    return yaml.load(raw) as Workflow;
  };
  const startAt = (wf: Workflow, job: string): number => (wf.jobs[job]?.steps ?? []).findIndex(isStart);

  test('real ci.yml is accepted: every supabase start is checked before and diagnosed after', () => {
    const v = startViolations(ci);
    expect(v, `the port check or the diagnostic is missing or misshapen:\n  ${v.join('\n  ')}`).toEqual([]);
  });

  test('plant — the port check missing from one job is rejected, naming that job', () => {
    const wf = fresh();
    const steps = wf.jobs['db-tests']?.steps ?? [];
    const at = startAt(wf, 'db-tests');
    wf.jobs['db-tests'] = { steps: steps.filter((_, i) => i !== at - 1) };
    expect(steps.length - (wf.jobs['db-tests'].steps ?? []).length, 'precondition: the plant removed no step').toBe(1);
    const v = startViolations(wf).join('\n');
    expect(v).toContain(`db-tests: the step before supabase start is not the bare "${CHECK_RUN}"`);
    expect(v, 'the plant is attributed to a job it did not touch').not.toContain('golden-path');
  });

  test('plant — the port check placed AFTER the start is rejected', () => {
    const wf = fresh();
    const steps = [...(wf.jobs['golden-path']?.steps ?? [])];
    const at = steps.findIndex(isStart);
    const [moved] = steps.splice(at - 1, 1);
    steps.splice(at, 0, moved as Step);
    wf.jobs['golden-path'] = { steps };
    expect(startAt(wf, 'golden-path'), 'precondition: the plant did not move the check behind the start').toBeLessThan(steps.indexOf(moved as Step));
    expect(startViolations(wf).join('\n')).toContain(`golden-path: the step before supabase start is not the bare "${CHECK_RUN}"`);
  });

  test('plant — a port check whose failure is swallowed is rejected in both jobs', () => {
    const v = startViolations(planted(`run: ${CHECK_RUN}`, `run: ${CHECK_RUN} || true`, 2)).join('\n');
    for (const job of START_JOBS) expect(v).toContain(`${job}: the step before supabase start is not the bare "${CHECK_RUN}"`);
  });

  test.each([
    ['continue-on-error', { 'continue-on-error': true }, 'db-tests: the port check has continue-on-error'],
    ['a condition', { if: 'always()' }, 'db-tests: the port check is conditional (if: always()); it must always run'],
  ])('plant — a port check with %s is rejected', (_label, extra, message) => {
    const wf = fresh();
    Object.assign((wf.jobs['db-tests']?.steps ?? [])[startAt(wf, 'db-tests') - 1] as Step, extra);
    expect(startViolations(wf)).toEqual([message]);
  });

  test('plant — the retired reservation put back is rejected', () => {
    const wf = fresh();
    wf.jobs['db-tests']?.steps?.unshift({ run: 'sudo sysctl -w net.ipv4.ip_local_reserved_ports=24320-24329' });
    expect(startViolations(wf)).toEqual(['db-tests: a step writes a kernel setting; the reservation is retired']);
  });

  test('plant — a diagnostic still looking at the old ports is rejected in both jobs', () => {
    const v = startViolations(planted(DIAGNOSED_AWK, '/:5432[0-9]$/', 2));
    expect(v).toEqual(START_JOBS.map((j) => `${j}: the diagnostic step does not look at ${DIAGNOSED}`));
  });

  test('plant — the diagnostic step missing after one start is rejected', () => {
    const wf = fresh();
    const steps = wf.jobs['db-tests']?.steps ?? [];
    const at = startAt(wf, 'db-tests');
    wf.jobs['db-tests'] = { steps: steps.filter((_, i) => i !== at + 1) };
    expect(steps.length - (wf.jobs['db-tests'].steps ?? []).length, 'precondition: the plant removed no step').toBe(1);
    const v = startViolations(wf).join('\n');
    expect(v).toContain('db-tests: the diagnostic step after supabase start does not run if: failure()');
  });

  test('plant — a diagnostic without if: failure() is rejected', () => {
    const wf = fresh();
    const step = (wf.jobs['golden-path']?.steps ?? [])[startAt(wf, 'golden-path') + 1] as Step;
    expect(step.if, 'precondition: the diagnostic had no condition to remove').toBe('failure()');
    delete step.if;
    expect(startViolations(wf)).toEqual(['golden-path: the diagnostic step after supabase start does not run if: failure() (reads undefined)']);
  });

  test('plant — a diagnostic that is present but not adjacent is rejected', () => {
    const wf = fresh();
    const steps = [...(wf.jobs['db-tests']?.steps ?? [])];
    steps.splice(startAt(wf, 'db-tests') + 1, 0, { name: 'something in between', run: 'echo between' });
    wf.jobs['db-tests'] = { steps };
    expect(startViolations(wf).join('\n')).toContain('db-tests: the diagnostic step after supabase start does not run if: failure()');
  });

  test.each([
    ['a teardown', 'supabase stop'],
    ['a retry word', 'echo retry'],
    ['a sleep', 'sleep 5'],
    ['an ignore-health-check', 'echo --ignore-health-check'],
    ['a swallowed failure', 'docker ps -a || true'],
  ])('plant — a diagnostic holding %s is rejected', (_label, extra) => {
    const wf = fresh();
    const step = (wf.jobs['db-tests']?.steps ?? [])[startAt(wf, 'db-tests') + 1] as Step;
    const before = step.run;
    step.run = `${step.run ?? ''}\n${extra}\n`;
    expect(step.run, 'precondition: the plant changed nothing').not.toBe(before);
    expect(startViolations(wf).join('\n')).toContain('which retries, tears down or hides the failure');
  });

  test('plant — a start wrapped in a retry is rejected', () => {
    const wf = fresh();
    const step = (wf.jobs['golden-path']?.steps ?? [])[startAt(wf, 'golden-path')] as Step;
    step.run = 'npx supabase start || npx supabase start';
    expect(startViolations(wf).join('\n')).toContain('golden-path: the start step is not the bare "npx supabase start"');
  });

  test('plant — a third job that starts supabase without the steps is rejected', () => {
    const wf = fresh();
    wf.jobs['extra-job'] = { steps: [{ run: 'npx supabase start' }] };
    const v = startViolations(wf).join('\n');
    expect(v).toContain('extra-job: no step precedes supabase start');
    expect(v).toContain('the jobs that run supabase start are [db-tests, golden-path, extra-job], not exactly [db-tests, golden-path]');
  });

  test('anti-vacuity — a workflow with no supabase start fails', () => {
    const v = startViolations({ jobs: { 'repo-lint': { steps: [{ run: 'npm ci' }] } } });
    expect(v, 'the checker passed a workflow holding none of its jobs').toEqual([
      'the jobs that run supabase start are [], not exactly [db-tests, golden-path]',
    ]);
    expect(startViolations({ jobs: {} }).length, 'the checker passed an empty workflow').toBe(1);
  });

  test('anti-vacuity — the real corpus holds both starts', () => {
    const starts = Object.entries(ci.jobs).filter(([, j]) => (j.steps ?? []).some(isStart)).map(([n]) => n);
    expect(starts.sort(), 'the real workflow does not hold exactly the two named starts').toEqual([...START_JOBS].sort());
  });
});

describe('scripts/check_local_ports.mjs: every port is below the ephemeral range, read from the kernel (GW)', () => {
  test("the real config.toml is accepted against this machine's own kernel", () => {
    const r = check(REPO_ROOT);
    expect(r.status, `a port the stack names is inside this machine's ephemeral range:\n${r.out}`).toBe(0);
    expect(r.out, 'the floor was not read from the kernel').toMatch(/^Ephemeral range starts at \d+ \((\/proc\/sys\/net\/ipv4\/ip_local_port_range|sysctl net\.inet\.ip\.portrange\.first and net\.inet\.ip\.portrange\.hifirst)\)\.$/m);
    expect(r.out).toContain('PASS: all 8 ports are below it.');
  });

  test("the real config.toml is accepted against Linux's default range", () => {
    const r = withScratch((root) => {
      place(root, 'range', LINUX);
      return check(REPO_ROOT, join(root, 'range'));
    });
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('Ephemeral range starts at 32768');
  });

  test('plant — the ports as they were until 2026-12-27 are rejected, each by name', () => {
    const old = configToml.replace(/^(\w*port = )2432(\d)$/gm, '$15432$2');
    expect(old, 'precondition: the plant changed nothing').not.toBe(configToml);
    const r = checkPlanted(old, LINUX);
    expect(r.status, `the old ports were accepted:\n${r.out}`).toBe(1);
    expect(r.out).toContain('not below the ephemeral range');
    expect(r.out).toContain('api.port = 54321, db.port = 54322, db.shadow_port = 54320, db.pooler.port = 54329, studio.port = 54323, local_smtp.port = 54324, analytics.port = 54327');
  });

  test('plant — a kernel whose range starts lower is rejected: the floor is read, not assumed', () => {
    const r = checkPlanted(configToml, '10000 65535\n');
    expect(r.status, `ports inside a widened range were accepted:\n${r.out}`).toBe(1);
    expect(r.out).toContain('api.port = 24321');
    expect(r.out, 'a port below the lowered floor was blamed').not.toContain('edge_runtime.inspector_port = 8083');
  });

  test('the boundary — the first port of the range is refused and the one below it is accepted', () => {
    expect(checkPlanted('[api]\nport = 32768\n', LINUX).status).toBe(1);
    expect(checkPlanted('[api]\nport = 32767\n', LINUX).status).toBe(0);
  });

  test('a commented-out port is not read (the ordinary valid input)', () => {
    const r = checkPlanted('[api]\nport = 24321\n# smtp_port = 54399\n', LINUX);
    expect(r.status, r.out).toBe(0);
    expect(r.out).toContain('PASS: all 1 ports are below it.');
  });

  test.each([
    ['anti-vacuity — a config.toml that names no port', '[api]\nenabled = true\n', LINUX, 'supabase/config.toml names no port, so no port was checked'],
    ['an empty range file', '[api]\nport = 24321\n', '', 'the ephemeral port range could not be read from this machine, so no port was checked'],
    ['a range file that is not a range', '[api]\nport = 24321\n', '32768\n', 'the ephemeral port range could not be read from this machine, so no port was checked'],
  ])('%s is exit 2, never a pass', (_label, toml, range, message) => {
    const r = checkPlanted(toml, range);
    expect(r.status, r.out).toBe(2);
    expect(r.out).toContain(message);
    expect(r.out).not.toContain('PASS');
  });

  test('a missing config.toml is exit 2, never a pass', () => {
    const r = withScratch((root) => check(root));
    expect(r.status, r.out).toBe(2);
    expect(r.out).toContain('a file this check needs could not be read, so no port was checked');
  });
});
