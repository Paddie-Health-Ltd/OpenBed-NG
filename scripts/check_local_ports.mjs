#!/usr/bin/env node
/**
 * scripts/check_local_ports.mjs
 *
 * EVERY HOST PORT THE LOCAL STACK NAMES LIES BELOW THIS MACHINE'S EPHEMERAL RANGE, READ FROM ITS
 * OWN KERNEL (R-2026-09-30-224 GW ruling 2; it replaces the port reservation of R-2026-09-30-206 GF).
 *
 * WHY. `supabase start` failed in CI with "address already in use" on a port between 54320 and
 * 54329. Those lie inside Linux's default ephemeral range, so the kernel may hand one to any
 * outbound connection. On 2026-12-27 (run 52043621536) the holder was OBSERVED: the runner's own
 * agent, using 54322 as the local end of a connection to GitHub, with GF's reservation in force. A
 * reservation keeps the kernel from handing a port out later; it cannot free one already held. A
 * port below the range is never handed out, so nothing has to be reserved.
 *
 * WHAT IT READS. The ports: every uncommented `port`-like key of supabase/config.toml, enabled
 * section or not, because enabling one must not bring the fault back. The floor: Linux,
 * /proc/sys/net/ipv4/ip_local_port_range; macOS, the lower of net.inet.ip.portrange.first and
 * net.inet.ip.portrange.hifirst. Never a number written here.
 *
 * WHERE IT RUNS. In CI, in the step before each `supabase start`, on the runner that is about to bind
 * the ports (tests/compliance/ci_supabase_start_ports.test.ts holds that). It changes nothing.
 *
 * NOT ASSERTED HERE, deliberately: that the ports are FREE. A program can still bind one of them by
 * name; `supabase start` then fails and says so, and the diagnostic step after it names the holder.
 *
 * GUARD CLASS (code-pipeline Clause 5): LIVE.
 *
 * Usage: node scripts/check_local_ports.mjs [ROOT] [RANGE_FILE]
 *   ROOT        the repository to read (default: this one); a test aims it at a scratch tree.
 *   RANGE_FILE  read the range from this file, in the form /proc gives it, instead of the kernel.
 * Exit: 0 every port is below the floor; 1 a port is not; 2 the check could not run.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..');
const rangeFile = process.argv[3] ?? (process.platform === 'linux' ? '/proc/sys/net/ipv4/ip_local_port_range' : undefined);

/** `section.key` -> port, for every uncommented key ending in `port`. */
function readPorts(toml) {
  const ports = [];
  let section = '';
  for (const line of toml.split('\n')) {
    const s = /^\s*\[([^\]]+)\]/.exec(line);
    if (s !== null) section = s[1];
    const m = /^\s*(\w*port)\s*=\s*(\d+)\s*(?:#.*)?$/.exec(line);
    if (m !== null) ports.push([`${section}.${m[1]}`, Number(m[2])]);
  }
  return ports;
}

/** The first port of the ephemeral range, and where it was read. Null when it could not be read. */
function readFloor() {
  if (rangeFile !== undefined) {
    const m = /^\s*(\d+)\s+(\d+)\s*$/.exec(readFileSync(rangeFile, 'utf8'));
    return m === null ? null : { floor: Number(m[1]), source: rangeFile };
  }
  const keys = ['net.inet.ip.portrange.first', 'net.inet.ip.portrange.hifirst'];
  const r = spawnSync('/usr/sbin/sysctl', ['-n', ...keys], { encoding: 'utf8', timeout: 5000 });
  const values = (r.stdout ?? '').trim().split('\n').map(Number);
  if (r.status !== 0 || values.length !== 2 || !values.every((v) => Number.isInteger(v) && v > 0)) return null;
  return { floor: Math.min(...values), source: `sysctl ${keys.join(' and ')}` };
}

let ports;
let range;
try {
  ports = readPorts(readFileSync(join(root, 'supabase', 'config.toml'), 'utf8'));
  range = readFloor();
} catch (e) {
  console.error(`ERROR: a file this check needs could not be read, so no port was checked: ${e.message}`);
  process.exit(2);
}
if (ports.length === 0) {
  console.error('ERROR: supabase/config.toml names no port, so no port was checked');
  process.exit(2);
}
if (range === null) {
  console.error('ERROR: the ephemeral port range could not be read from this machine, so no port was checked');
  process.exit(2);
}

console.log(`Ephemeral range starts at ${range.floor} (${range.source}).`);
const inside = ports.filter(([, port]) => port >= range.floor);
for (const [name, port] of ports) console.log(`  ${port}  ${name}`);
if (inside.length > 0) {
  console.error(`ERROR: not below the ephemeral range, so another program can be holding it when the stack starts: ${inside.map(([n, p]) => `${n} = ${p}`).join(', ')}`);
  process.exit(1);
}
console.log(`PASS: all ${ports.length} ports are below it.`);
