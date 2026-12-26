#!/usr/bin/env node
// ============================================================
// scripts/public_output_reading.mjs
// ============================================================
// THE READING AND THE COMPARISON BEHIND scripts/readback_public_output.sh, which is
// its only caller (R-2026-09-30-221 GT, D). That script fetches beds.json and runs one
// query; this turns the two answers into a fingerprint, or compares them with one.
//
//   node public_output_reading.mjs check FINGERPRINT
//   node public_output_reading.mjs before DB-JSON BODY STATUS
//   node public_output_reading.mjs after  DB-JSON BODY STATUS FINGERPRINT
//
// WHY A WARD MAY BE LEFT OUT, AND ONLY A WARD. Wards publish while an apply runs. A ward's
// report (publish_ward_status, 026) appends an app.ward_status_event row beside its write,
// so a ward with an event newer than the newest one the before-reading saw has a reason to
// read differently, and it is named and left out. A ward that reads differently with NO
// newer event was changed by something else, and that is a STOP: an operator adding a
// category (020) writes a row and no event, and reads that way. Facility rows have no such stream, so they are
// always compared. lga_rollup sums wards, so it is compared only if no ward moved.
//
// Every outcome has its own exit code, none of them 1, because an uncaught exception
// exits 1 and must never be read as a verdict (test-conventions, 2026-09-10):
//   0 done (before: recorded; after: every row compared is as it was)
//   20 a part reads WRONG      21 nothing public before or after
//   22 as it was, but every ward was left out      23 too early to read; wait
//   24 beds.json is no snapshot, so there is no baseline      2 could not run
// ============================================================
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const shape = JSON.parse(readFileSync(new URL('../packages/fixtures/snapshot-shape.json', import.meta.url), 'utf8'));
const WARD_ID = shape.wardColumns.indexOf('facility_id');
const WARD_CATEGORY = shape.wardColumns.indexOf('category');

// now() is stamped when a transaction STARTS and its rows are seen when it COMMITS, so a
// snapshot generated just after a write may still not hold it.
const MARGIN_MS = 10_000;
// The rollup job runs every five minutes (017).
const ROLLUP_MS = 5 * 60_000 + MARGIN_MS;

const FINGERPRINT = /^beds\.json=(\d+\/\d+:[0-9a-f]{12}),facility_public=(\d+:[0-9a-f]{12}),lga_rollup=(\d+:[0-9a-f]{12}),event=(\d+),wards=(none|[0-9a-f]{8}:(?:[0-9a-f]{8}|-):(?:[0-9a-f]{8}|-)(?:\+[0-9a-f]{8}:(?:[0-9a-f]{8}|-):(?:[0-9a-f]{8}|-))*),sum=([0-9a-f]{12})$/;

const sha = (text, n) => createHash('sha256').update(text).digest('hex').slice(0, n);
const keyOf = (facilityId, category) => sha(`${facilityId}:${category}`, 8);

/** The parts of a fingerprint, or null if it is not one this script printed, whole. */
function parse(text) {
  const m = FINGERPRINT.exec(text);
  if (m === null || sha(text.slice(0, text.lastIndexOf(',sum=')), 12) !== m[6]) return null;
  const wards = new Map();
  if (m[5] !== 'none') {
    for (const part of m[5].split('+')) {
      const [key, table, beds] = part.split(':');
      wards.set(key, { table, beds });
    }
  }
  return { beds: m[1], facility: m[2], rollup: m[3], event: Number(m[4]), wards };
}

/** What beds.json holds, or {bad} when it is not a snapshot. */
function readBeds(path, status) {
  if (status !== '200') return { bad: `status-${status}` };
  let s;
  try { s = JSON.parse(readFileSync(path, 'utf8')); } catch { return { bad: 'not-a-snapshot' }; }
  const generated = Date.parse(s?.generated_at);
  if (!Array.isArray(s?.facilities) || !Array.isArray(s.wards) || Number.isNaN(generated)
      || s.wards.some((w) => !Array.isArray(w) || w.length !== shape.wardColumns.length)) return { bad: 'not-a-snapshot' };
  const wards = new Map();
  for (const row of s.wards) {
    const key = keyOf(row[WARD_ID], row[WARD_CATEGORY]);
    if (wards.has(key)) throw new Error('beds.json lists one ward twice, so its rows cannot be told apart');
    wards.set(key, sha(JSON.stringify(row), 8));
  }
  // facility_extras carries the public address (031), so it is part of what a facility reads as.
  const facilities = sha(JSON.stringify([s.facilities, s.facility_extras ?? null]), 12);
  return { generated, wards, facilities: `${s.facilities.length}/${s.wards.length}:${facilities}` };
}

const COUNTED = /^\d+:[0-9a-f]{12}$/;
const isTime = (v) => v === null || Number.isSafeInteger(v);

function readDb(path) {
  let d;
  try { d = JSON.parse(readFileSync(path, 'utf8')); } catch { d = null; }
  if (d === null || typeof d !== 'object' || !COUNTED.test(d.facility_public) || !COUNTED.test(d.lga_rollup)
      || !Number.isSafeInteger(d.event) || !Number.isSafeInteger(d.now) || !isTime(d.event_at) || !isTime(d.quiet_event_at)
      || !isTime(d.applied_at) || !Array.isArray(d.wards) || !Array.isArray(d.events)) {
    throw new Error('the database did not answer the one JSON row the query builds');
  }
  const wards = new Map(d.wards.map((w) => [keyOf(w.f, w.c), w.d]));
  if (wards.size !== d.wards.length) throw new Error('ward_public lists one ward twice, so its rows cannot be told apart');
  // A facility that is not public is never named: this output is pasted into a public runbook.
  const clean = (name) => String(name).replace(/[^\p{L}\p{N}\p{P}\p{Zs}]/gu, '?');
  const names = new Map([...d.wards, ...d.events].map((w) => [keyOf(w.f, w.c), w.n === null ? 'a ward of a facility that is not public' : `${clean(w.n)}, ${w.c}`]));
  return { ...d, wards, names };
}

function describe(beds, db) {
  console.log(`  beds.json        facilities/wards:digest  ${beds.bad ?? beds.facilities}   (the digest is over the facilities)`);
  console.log(`  facility_public  rows:digest              ${db.facility_public}`);
  console.log(`  ward_public      rows                     ${db.wards.size}   (each row has its own digest)`);
  console.log(`  lga_rollup       rows:digest              ${db.lga_rollup}   (updated_at left out)`);
  console.log(`  newest ward report                        event ${db.event}`);
}

function before(db, beds) {
  describe(beds, db);
  if (beds.bad !== undefined) {
    console.log(`BAD ${beds.bad}`);
    return 24;
  }
  // beds.json and the rollup follow a ward's report by up to one run of their jobs. Taken
  // sooner, the baseline would hold the ward's OLD row beside its new event, and the later
  // reading would STOP on a change that was already made.
  if (db.event_at !== null && beds.generated < db.event_at + MARGIN_MS) {
    console.log('WAIT: a ward reported moments ago and beds.json does not hold it yet, so this is no baseline. Wait two minutes and run the same command again.');
    return 23;
  }
  if (db.quiet_event_at !== null && db.now < db.quiet_event_at + ROLLUP_MS) {
    console.log('WAIT: a ward that only the area totals count reported moments ago, so this is no baseline. Wait six minutes and run the same command again.');
    return 23;
  }
  const keys = [...new Set([...db.wards.keys(), ...beds.wards.keys()])].sort();
  const wards = keys.map((k) => `${k}:${db.wards.get(k) ?? '-'}:${beds.wards.get(k) ?? '-'}`).join('+') || 'none';
  const text = `beds.json=${beds.facilities},facility_public=${db.facility_public},lga_rollup=${db.lga_rollup},event=${db.event},wards=${wards}`;
  console.log(`FINGERPRINT ${text},sum=${sha(text, 12)}`);
  return 0;
}

function after(db, beds, was) {
  describe(beds, db);
  // The edge may still serve a snapshot from before the apply, which would show nothing about it.
  if (beds.bad === undefined && db.applied_at !== null && beds.generated < db.applied_at + MARGIN_MS) {
    console.log('WAIT: beds.json was generated before the newest migration finished, so it cannot show what the apply did. Wait two minutes and run the same command again. If it still says this after ten minutes, STOP and report: the snapshot is not being regenerated.');
    return 23;
  }
  let wrong = 0;
  const ok = (label, text) => console.log(`  ok     ${label}: ${text}`);
  const bad = (label, read, must) => { wrong += 1; console.log(`  WRONG  ${label}: read '${read}', ${must}`); };
  const same = (label, is, expected) => (is === expected ? ok(label, is) : bad(label, is, `must be '${expected}'`));

  console.log();
  console.log('=== against the reading taken before the apply ===');
  const moved = new Map(db.events.filter((e) => e.id > was.event).map((e) => [keyOf(e.f, e.c), e.id]));
  for (const [key, id] of moved) console.log(`  MOVED  ${db.names.get(key)}: it reported after the before-reading (event ${id}), so it is left out of the comparison`);

  if (db.event < was.event) bad('newest ward report', `event ${db.event}`, `must not be below event ${was.event}: reports are never removed`);
  // The ward count moves with a ward that was left out, so only the facility half is compared here.
  const facilityHalf = (part) => part.replace(/\/\d+:/, ':');
  if (beds.bad !== undefined) bad('beds.json', beds.bad, 'must be a snapshot');
  else same('beds.json facilities', facilityHalf(beds.facilities), facilityHalf(was.beds));
  same('facility_public', db.facility_public, was.facility);

  const sides = [['ward_public', 'table', db.wards]];
  if (beds.bad === undefined) sides.push(['beds.json wards', 'beds', beds.wards]);
  let compared = 0;
  for (const [label, side, rows] of sides) {
    let agreed = 0;
    const wrongBefore = wrong;
    for (const key of new Set([...was.wards.keys(), ...rows.keys()])) {
      const then = was.wards.get(key)?.[side] ?? '-';
      const is = rows.get(key) ?? '-';
      const name = db.names.get(key) ?? `a ward no longer listed (${key})`;
      if (moved.has(key)) {
        // A report changes a row and never removes one.
        if (then !== '-' && is === '-') bad(`${label}, ${name}`, 'no row', 'must still have one: a report never removes a ward');
        continue;
      }
      if (then === '-' && is === '-') continue;
      if (then === is) agreed += 1;
      else bad(`${label}, ${name}`, is === '-' ? 'no row' : is, `must be ${then === '-' ? 'absent' : `'${then}'`}: no report explains the change`);
    }
    compared += agreed;
    if (wrong === wrongBefore) ok(label, `${agreed} row(s) compared, each as it was`);
  }

  if (moved.size > 0) console.log(`  REPORT lga_rollup: read '${db.lga_rollup}', was '${was.rollup}'. Not compared, because a ward moved`);
  else same('lga_rollup', db.lga_rollup, was.rollup);

  if (wrong > 0) return 20;
  const empty = [db.facility_public, was.facility, db.lga_rollup, was.rollup].every((v) => v.startsWith('0:'))
    && [beds.facilities, was.beds].every((v) => v.startsWith('0/0:')) && was.wards.size === 0 && db.wards.size === 0;
  if (empty) return 21;
  return compared === 0 && moved.size > 0 ? 22 : 0;
}

try {
  const [mode, ...args] = process.argv.slice(2);
  if (mode === 'check') process.exit(parse(args[0] ?? '') === null ? 20 : 0);
  const db = readDb(args[0]);
  const beds = readBeds(args[1], args[2]);
  process.exitCode = mode === 'before' ? before(db, beds) : after(db, beds, parse(args[3]));
} catch (e) {
  console.log(`  ${e instanceof Error ? e.message : 'the reading failed'}`);
  process.exitCode = 2;
}
