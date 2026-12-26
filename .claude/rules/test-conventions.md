# Test Conventions (OpenBed-NG)

**Version 1.1 — 2026-12-26. Sunset review 2027-03-26 (+90 days).**
*The review due 2026-12-07 was done on 2026-12-26, nineteen days late (R-2026-09-30-221 GT).
What it changed is marked "Restated 2026-12-26" where it stands; version 1.0 was 2026-09-08.*

This file exists because these conventions were **ported by hand** from a
different project on a different stack (Python/pytest against a clinical
Postgres, in PH-Doc-Assistant-v1). Nothing is shared between the two
repositories — not a fixture, not a helper, not a line of code. Only the
*pattern* crossed over.

A pattern that lives only in the head of whoever ported it decays on the first
contribution by anyone else. So it is written down here as a rule, and the
compliance suite enforces the parts that can be enforced mechanically.

---

## 1. Test projects

Three vitest projects, and the split is about what they need, not what they cover.
*(Restated 2026-12-26: this said two, and left out `e2e`.)*

| Project | Needs | Location | Runs in CI as |
|---|---|---|---|
| `db` | Postgres **and** PostgREST, via `supabase start` | `tests/db/` | `db-tests` |
| `compliance` | the filesystem, plus an in-process DOM (`jsdom`) for the renderer legs | `tests/compliance/` | `compliance-tests` |
| `e2e` | the whole stack, GoTrue included, and it commits rows | `tests/e2e/` | `golden-path` |

**The `compliance` row said "nothing but the filesystem" until 2026-09-20**, and it
is widened rather than quietly outgrown. `jsdom` runs in-process and needs no
service, so the property that row protects — this project runs anywhere, with
nothing started — still holds. What changed is that one control has to read
**rendered text**: "no facility has joined" and "no beds are available" are
different facts, and a test over the payload passes while the page lies
(R-2026-09-20-29 E2).

**Why that control is HERE and not in `e2e`, which is where a browser-ish test
belongs by shape.** Phase 1 of `scripts/run_e2e.sh` is ALLOWED TO BE RED: only
`tests/e2e/ratchet.test.ts` gates, and it gates the golden path's own steps. A control
placed there could fail without failing the check. A red in `compliance` blocks.
*Restated 2026-12-26. The reason given here until then was that the script "runs two
NAMED files", so that a new file under `tests/e2e/` "is never executed" and had to be
added to the script. That stopped being true on 2026-09-20 (R-2026-09-20-30 C2), when
phase 1 began to discover every file in the directory.*

**One more input, optional, since 2026-10-06 (FU-1):** the founder's records directory,
named by `OPENBED_RECORDS_DIR` and unset by default. Only the real-record legs of a
guard use it, and where it is unset they skip by name; section 6 states the exception
and its limits. Nothing about the property above changes: the project still runs
anywhere with nothing started.

**No required job is ever paths-filtered.** GitHub counts a skipped required check as
passing, so a required check with an `if:` on a paths filter is not a gate on
the pull requests it skips — it is a gate that reports success on exactly the
changes it did not examine. `tests/compliance/ci_required_checks_not_paths_filtered.test.ts`
enforces this mechanically, because it is the easiest thing in the repository to
regress and the hardest to notice.

---

## 2. The plant-then-assert contract

**Every compliance guard ships three legs. A guard with fewer is not merged.**

1. **PLANT.** Construct the false-green the guard exists to catch, feed it to the
   checker, and assert the checker **rejects** it. One plant per distinct failure
   mode, not one per guard.
2. **ACCEPT.** Assert the checker **accepts** the real artefact as it stands.
3. **ANTI-VACUITY.** Assert the checker **fails** when its input corpus is empty.

The reason all three are required:

> A guard that rejects everything is a rubber stamp. A guard that accepts
> everything is the defect it was written to close. And a guard that silently
> scanned zero files reports the same green as a guard that scanned the whole
> repository and found nothing.

The third leg is the one people leave out, and it is the one that catches a
`find` whose path stopped resolving after a directory rename.

### Four ways a leg becomes unprovable (2026-09-10, extended 2026-09-11)

A plant proves the leg that fires FIRST. Everything after it is unverified and
looks identical to a working leg: green. That is the general defect; these are
the three specific shapes this repository produced in a single branch, each
named with the instance that produced it so a reader can see the rule came from
a defect rather than from taste.

**(a) An instrument must not accept prose as evidence, including its own header
comments.** A check that searches a file for a string will find that string in
the comment explaining the check. Every guard here documents its own failure
messages in its test's header, so a measurement that greps FILES rather than
ASSERTIONS counts documentation as proof. Evidence is an executed assertion —
a `toContain(...)` argument — never a line of source that happens to contain the
words. *Instance: the leg-coverage measurement reported three legs proved where
one was, inside the instrument built to measure exactly this shape.*

**(b) A leg guarded by an identity check against the production object can never
be reached by a plant**, because a plant is by construction not the production
object. Any condition of that form makes the branch below it unprovable, and it
reads as ordinary defensive coding. *Instance: `if (reg === guards && ...)` in
the leg register's own violation function, which meant the stale-entry branch
ran only for the real register — written while building the thing whose whole
purpose is finding legs in unprovable shapes.*

**(c) A baseline is a historical fact and must never be a live assertion
target.** Asserting a current total against the baseline demands the record be
rewritten in order to record progress, which is the one thing a baseline must
never do. Measure against the register; keep the baseline immutable and assert
`current >= baseline` so progress is free and regression is not. *Instance:
`expect(legs.length).toBe(baseline.legs_total)` reddened the moment a legitimate
new guard was added.*

**(d) An instrument's corpus must cover every file type and location its
description claims.** A guard scoped to `*.sh` that calls itself a check over
"scripts" is making a claim its corpus does not support, and **the gap is
invisible from the green**: the uncovered region produces no failures because
nothing ever looked at it. Non-empty is not enough, and §3 applies here too —
**declare the scope, then assert the discovered corpus against the declared
matrix by identity.** One plant per declared extension × declared location, each
of which must be rejected. *Instances, five in three days, which is what makes
this a category rather than an oversight: the leg matcher recognising one
spelling of an assertion and having to be widened four separate times;
`PLANNING_DOC`'s directory scope in `tests/compliance/no_phantom_paths.test.ts`;
`scripts/attest_counts.mjs` carrying five untested legs because the leg parser's
corpus was `scripts/*.sh` — extending it to `.mjs` before writing a `.mjs`
script is the only reason `scripts/provision_ward_account.mjs` did not ship the
same way; the same parser matching `.mjs` failure sites LINE BY LINE, so a
`throw new Error(` whose message sat on the next line was invisible and
`scripts/scan_bundle_credentials.mjs` was reported as having no legs at all; and
the instrument register's corpus being one file and one shape, so a refusal
raised in `tests/compliance/_legs.ts` — the code that decides what a leg IS —
sat outside the register that enforces registration.*

> **The tell is a description broader than a filter.** "Scripts" and `*.sh`.
> "Failure sites" and one line. "The instrument" and one file. Wherever a header
> names a class and the code names a subset, the difference is uncovered and
> silent. Write the filter next to the claim and make a test read both.

**And the fifth, which is about the other direction.** A guard that REFUSES
LEGITIMATE INPUT is disabled by the next person who hits it: they run the tool,
it rejects something ordinary, and the fix that presents itself at 2am is to
loosen or bypass the check — at which point the guard is gone and whatever it
closed is open again. **Every guard that parses user-supplied input carries at
least one positive control that is the MOST ORDINARY VALID INPUT**, not an edge
case. For a file-scanning lint that is its real-corpus ACCEPT leg, which most
already have; for anything parsing a URL, a path or an argument it must be
written deliberately. *Instance: an anchored host check in `scripts/seed.sh`
stripped credentials before the scheme, so an ordinary credential-free local URL
parsed its host as `postgresql` and was refused. It failed closed, which is the
safe direction and is not the end of the story.*

**Plants must be constructed, never committed.** Write the planted artefact into
a temporary directory and point the checker at it. This is why every lint script
in `scripts/` takes an optional root directory as `$1` — that argument exists so
a test can aim the script at a scratch tree. Do not remove it because it looks
unused; it is the seam the whole contract hangs on.

---

## 3. Assert on parsed identity, never on a count of matching lines

`grep -c 'timeout-minutes' ci.yml == 7` is complete on the **presence** axis and
blind on two others:

- **Value.** Seven occurrences of `timeout-minutes: 1` satisfy it, and would
  cancel every job.
- **Identity.** Seven timeouts on the *wrong seven jobs* satisfy it after a
  rename.

So parse the artefact — YAML with `js-yaml`, SQL with a real scan, TypeScript
with the source text keyed to identifiers — and assert against **named** things.
Where a checked-in literal table of expected names is used, that is deliberate:
it decays loudly, because `set(parsed) === set(table)` reddens the moment
something is added or renamed. That is a feature, not a magic number.

---

## 4. Name what you are not asserting, and why

Every guard file carries a header comment. Where there is a control the file
deliberately does **not** implement, say so, in a block that begins:

```
NOT ASSERTED HERE, deliberately: <the control> — <why it is unbuildable here>.
```

Naming an unbuildable control as unbuildable is the discipline. Shipping it as a
test that appears to check it is theatre, and it is the specific defect Clause 4
of `.claude/rules/code-pipeline.md` exists to prevent.

Three live examples in this repository, all of which must stay named rather than
faked:

- The Supabase project's **region pin** (`eu-west-1`) is **assertable and
  deliberately not asserted** — note the difference, because it is the whole
  point of this section. A test *could* call the Supabase Management API. It does
  not, because that needs a management token in CI, in a public repository, for a
  class of credential the SOP says cannot be rotated quietly. So: *assertable
  only via the Management API; declined on credential-surface grounds; verified
  as a runbook step instead.*

  This entry previously read "cannot be asserted from inside the repository at
  all." That was the wrong reason, and a wrong reason is a false fact even when
  the conclusion happens to hold. **"Impossible" and "possible but declined for a
  named reason" are different claims**, and only the second is true here. When
  you write a NOT-ASSERTED entry, the reason carries as much weight as the
  verdict — someone will later decide whether to build the control, and they will
  decide from the reason.
- The **hosted** exposed-schemas list is a dashboard setting. The local
  `supabase/config.toml` is asserted; the hosted one is a runbook step.
- **Append-only enforcement does NOT differ between local and hosted on the
  role-attribute axis — observed 2026-09-15.** This entry used to say it did,
  because "Supabase's `postgres` role is superuser locally and is not hosted".
  That was wrong in BOTH directions:
  - local `postgres` reads `rolsuper f`, `rolbypassrls t` (Supabase CLI 2.117.0,
    PostgreSQL 17.6);
  - hosted `postgres` on `klrlpxysjsjpdkeqdhvl` reads `rolsuper f`,
    `rolbypassrls t` (observed by Cowork, read-only).

  The two role graphs match on those attributes. BYPASSRLS does not exempt a role
  from triggers, and hosted `postgres` is refused by the append-only trigger,
  not by 010's REVOKE (runbook step 8, 2026-09-13).

  **What stays true is the discipline:** a local green on a role-sensitive
  control is not a hosted fact until the hosted attribute is observed, and an
  asymmetry, once observed, belongs in the test's own header. It took an
  observation of both sides to close this entry; neither side alone would have.

---

## 5. Test-name grammar

Test names are the failure message. Someone reads them at 2am with no context.

**Database and RLS tests** use this grammar, from the sibling project's
`test_*_rls.py` files:

| Shape | Example |
|---|---|
| `<actor> <action> succeeds` | `ward staff at their own facility publishes successfully` |
| `<actor> <action> rejected` | `anon insert into ward_public is rejected` |
| `cross-tenant <action> rejected` | `cross-tenant write from facility A to facility B is rejected` |
| `missing-context <action> rejected` | `missing-auth publish is rejected with 42501` |
| `<subject> symmetry static` | `down migration symmetry static — every forward has a reversal` |
| `<subject> regression` | `ward_public column list regression — frozen list unchanged` |

**Compliance guards** name the leg explicitly, so a partial port is visible in
the test list alone:

| Leg | Shape |
|---|---|
| PLANT | `plant — <the false-green> is rejected` |
| ACCEPT | `real <artefact> is accepted` |
| ANTI-VACUITY | `anti-vacuity — checker over an empty corpus fails` |

**One name is fixed and must not be reworded.** The first assertion in
`tests/db/gate_truth_table.test.ts` is:

> `a never-set flag must not close the whole city — all flags UNKNOWN + accepting=true yields accepting_effective=true, gated_by=null`

It is written to explain itself in a CI log to someone who has never read the
schema. That is the entire point of it.

---

## 6. Loud failure

**No silent `try/catch` that degrades into a skip.** Not on a seed failure, not
on a connection failure, not on a missing fixture.

A test that skips because it could not reach the database reports the same green
as a test that ran and passed. If a `db` test cannot connect, it must **fail**
and say what it could not reach. The whole point of the RLS negative suite is
that it is the only evidence the boundary holds; a suite that quietly declines to
run is worse than no suite, because it produces a green check.

The corollary for Standard O: `skipped` is one of the six counts precisely so
that green-by-skip is visible in the attestation rather than invisible in a
terminal summary.

### A named exception: a subject held outside the repository *(added 2026-10-06, FU-3 a)*

The business and privacy records are not in this repository. They are held in the
founder's records directory, which `OPENBED_RECORDS_DIR` names; it is unset by
default, and unset in every public CI run. A guard over one of those records cannot
run its real-artefact ACCEPT leg where the record is absent. The rule above holds
with ONE exception, limited as follows, and nothing outside it is excused:

- **Only the real-artefact ACCEPT leg may skip, and only when the variable is UNSET.**
  The guard's PLANT and ANTI-VACUITY legs (section 2) run over constructed input in
  every run, public CI included. All three legs are still written; for these guards
  the ACCEPT leg is conditional on the variable.
- **When the variable is SET the leg never skips.** A record that cannot be read
  then reds, loudly, as this section requires. The empty string counts as set.
- **The listed legs are the whole exception.** Today the list is one test: the
  real-record leg of `tests/compliance/deferred_items.test.ts`. Adding a second is
  an edit to this paragraph, in the same pull request.
- **Each skipped test carries "needs OPENBED_RECORDS_DIR" in its own name,** so the
  junit file names the reason for every skip. Observed on 2026-10-06: a skipped case
  keeps its full name in the junit file, with an empty `skipped` element.
- **The leg runs where the records are.** The implementer runs it with the variable
  set before each pull request and states the result in the pull request body. That
  is a human step. No script or CI job enforces it and none is cited (Clause 4, the
  weaker form the repository can execute); what makes an omission visible is the
  `Records` line of the evidence block, SET or UNSET, and the `skipped=` count.

The guard class for these is LOCAL-ONLY (`.claude/rules/code-pipeline.md`, Clause 5),
and a records-absent skip is a declared, counted skip and not a quarantine (Standard O,
same file).

---

## 7. Two derivation sites are asserted in one block, never two

Where a rule is implemented twice — once in SQL and once in TypeScript — the
fixture is a single JSON file and **both call sites fire inside one `test.each`
body**. Not two blocks over the same fixture; one block.

Two blocks can be edited apart, skipped apart, and can drift while both stay
green. One block makes running one side without the other structurally
impossible. `tests/compliance/truth_table_single_source.test.ts` asserts that
this structure holds, and that no second literal copy of the table exists, **for the
gate only**.

This applies to `app.gate()` / `packages/gate/src/gate.ts`, and to the
`lga_rollup` k-floor rule / `packages/gate/src/rollup.ts`. The second pair fires in one
block in `tests/db/lga_rollup_kfloor.test.ts`, and nothing asserts that it stays so: it
is held by review. *(Restated 2026-12-26: this read as if the structure test covered both.)*

**Assert the divergent cases, not only the agreeing ones.** The rollup's
`sum = 0` cell is the worked example: Postgres *throws* on division by zero
while JavaScript returns `NaN`, and `NaN <= 0.40` is `false`. So an unguarded
ratio makes SQL error and TypeScript silently suppress — the two layers
disagreeing, in opposite directions, with neither reporting a problem. That is
the same shape as the tri-state bug, and it is why the branch order is fixed in
the migration rather than left to the query author.

---

## 8. Free-text field for future porters

If you port another convention from PH-Doc-Assistant-v1, or invent one here, add
it to this file in the same pass — not to a commit message, not to a PR comment,
and not to your own memory of how it is done. If it is worth following twice it
is worth a paragraph here.

### Invented here: the shared-fixture link, when one block is impossible (2026-09-08)

Section 7 requires two derivation sites to fire inside ONE `test.each` body. Some
pairs cannot: they live in different vitest projects, and one of them has no
database. `app.audit_log`'s column list is the worked example — it is asserted
statically over the migration text in `compliance`, and over `information_schema`
in `db`.

**The rule for that case: both sides IMPORT one checked-in fixture, and neither
restates it.** That satisfies section 7's actual rationale — *two blocks can be
edited apart and drift while both stay green* — because drift then requires
editing the single file both of them read, which reddens both at once.

**The link must be CODE, not a comment claiming a link.** This is not a
hypothetical failure. Three places in this repository asserted, in the present
tense, that some other file kept a fixture and the catalogue in sync:
`packages/fixtures/public-relations.json`'s own comment,
`scripts/lint_from_allowlist.sh`, and the exposed-schemas note in
`tests/db/rls_anon_column_containment.test.ts`. **None of the three assertions
existed.** `tests/db/config_drift.test.ts` held a second literal copy of the names
and never imported the fixture. That is a Clause 5 defect — a mechanism present
and not reaching — and it was sitting inside the very pattern meant to prevent
drift. All three are now real imports.

If you add a fixture-backed guard, grep for the assertion you are about to claim
before you claim it.

### Invented here: a generated corpus must be generated in the same job (2026-09-09)

**A guard whose corpus is generated rather than checked in must generate it
inside the same CI job.** GitHub jobs do not share a workspace. An ACCEPT leg
over a build artefact the job does not produce is **vacuous in CI even when it
passes locally**, because a local working tree carries artefacts from previous
runs.

Observed on the first real CI run, not predicted. `compliance-tests` asserted
that the real built bundle is accepted -- the ACCEPT leg of §2's contract -- but
only `bundle-guards` ran `npm run build`. It had passed locally for weeks purely
because a developer had already built.

**The anti-vacuity leg is what caught it**, and it failed loudly with a message
that named the fix. That is §2's third leg doing exactly the job it was written
for, on its first encounter with a real environment. Where a guard's corpus is
generated, the anti-vacuity leg is not a formality -- it is the only thing
standing between a green check and a check that examined nothing.

### Invented here: confirm the plant actually planted (2026-09-09)

**Confirm the plant actually mutated the artefact before concluding the guard
missed it.** A plant applied by `sed` or a regex against source can silently
no-op — the pattern misses, the file is unchanged, and the guard correctly
reports nothing wrong. **That is indistinguishable from a guard with a hole**,
and it points the investigation at the guard rather than at the plant.

Diff the planted file, or assert the mutation, as a **precondition of the PLANT
leg** rather than an afterthought.

§2's three legs do not cover this, and the gap is structural: **PLANT assumes the
plant took effect.** All three legs can report exactly what they should while the
thing under test was never touched.

Observed 2026-09-09 removing `ON_ERROR_STOP` from `scripts/run_migrations.sh`.
The pattern required a leading space and so missed `PSQL+=(-v ON_ERROR_STOP=1)`
— the branch actually in use locally. The suite passed, which looked like a hole
in a guard written an hour earlier. Re-planted correctly, it was caught twice
over. The cost of the wrong conclusion is an afternoon spent hardening something
that was already correct.

### Invented here: the ACCEPT leg carries the guard's output too (2026-09-09)

**Every leg of a plant-then-assert trio attaches the guard's stdout to its
assertion — including the legs that assert ACCEPTANCE.** The PLANT legs had it;
the ACCEPT and ANTI-VACUITY legs did not, because a bare `expect(status).toBe(0)`
reads as self-evident.

It is not. A leg asserting REJECTION that fails tells you one thing: the guard
did nothing. A leg asserting ACCEPTANCE that fails tells you the guard did
something, and **only its output says what** — which file, which check. Without
it the report is `expected 1 to be +0`, which is compatible with every hypothesis
and rules out none.

Observed 2026-09-09 on `tests/compliance/lint_migration_header.test.ts`. The
ACCEPT leg went red on GitHub Actions while passing on macOS, in a Debian
container single-file, and in that same container running the full ten-file
project. Excluding BSD-vs-GNU `awk`, bash 3.2 vs 5.2, a divergent corpus, and a
concurrent writer into the real migrations directory took several rounds and one
full CI cycle. The lint had printed the answer — a `FAIL:` line naming the file
and the check — and the test threw it away.

**Where the inputs are constructed rather than fixed, print the inputs too.** A
failure message that lists the scratch directory and the bytes actually written
separates "the plant did not land" from "the guard is wrong", which is the same
distinction §8's plant rule above is about, one layer out.

**And a rule about what this is not.** The instrumentation is not a fix, and a
green re-run of an unchanged commit is not a diagnosis. Both were recorded as an
OPEN, UNDIAGNOSED intermittent — see Appendix A1 of the 2026-09-10 handoff, held outside this repository —
because a
flake written down as "flaky" is a symptom accepted as a cause.

**The intermittent that produced this rule is now closed** — see
Appendix A1 of the 2026-09-10 handoff, held outside this repository. The instrumentation named the cause on
first outing, which is the entire argument for this rule: one CI failure with the
guard's output attached ended an investigation that seven excluded hypotheses had
not. **What it found is the next entry below.**

**If you are reading this because an ACCEPT leg just went red in CI, the stop
rule below still applies — it is scoped to the shape, not to the closed item.** Two things about it belong here rather than
only in the handoff, because this is the file you are in:

- **The signature is a shape, not a file.** *A compliance guard leg asserting
  acceptance goes red in CI and green locally on the same commit.* It is not
  scoped to `lint_migration_header.test.ts`; scoping it by filename would assume
  the cause is file-specific, which is exactly what is unknown.
- **Demonstrate the local green on the identical commit before attributing a red
  to it.** Presuming it is what turns one tracked item into a bucket for every
  red anyone would rather not look at — the growing-quarantine failure mode
  Standard O names. Check out the failing SHA, run the suite, show it green.

On a genuine recurrence the choice is a Standard O flaky carve-out with the full
three-run evidence, or making the job deterministic. There is no third option and
no "watch it for a while".

### Invented here: a fallback is a mechanism that can stop reaching (2026-09-09)

**A fallback path is correct on the day it is written and becomes a lie the day
the thing it falls back to dies — silently, because a fallback's whole purpose is
not to complain.** When you retire a mechanism, grep for what falls back to it.

`scripts/get_publishable_key.sh` preferred the new `sb_publishable_` key and fell
back to the legacy `anon` JWT. Reasonable when written. Legacy API keys were then
disabled — a one-line dashboard action — and from that moment the fallback could
only ever return a **dead key**, printed to stdout, indistinguishable from a good
one. Every probe drawing its key from there would have failed at *authentication*
with 401, before PostgREST consulted a schema, and an operator reading a runbook
that says "expect the request to be refused" would have ticked the box. **A dead
credential turns a boundary probe into a rubber stamp**, and it fails in the safe
looking direction, which is why nothing would have caught it.

The fix is the one this repository keeps arriving at: a missing publishable key
is now a **stop condition** with a message naming the cause, not a value to work
around.

**Count it, because the count is the finding.** This is the fourth instance in
one week of Clause 5's failure mode — a mechanism *present, and not reaching* —
as distinct from Clause 4's, which is a mechanism *absent*:

1. Three phantom cross-file links, all claiming a sync assertion that no file
   made (one finding, three call sites — see the shared-fixture entry above).
2. A rotation proof-of-death probe using `-o /dev/null` with a "401 **or 4xx**"
   checkbox, against a table that does not exist yet — so it passed on the 404
   that means *the key is alive and you tested nothing*.
3. Boundary curls written against `$ANON_KEY` after the legacy anon key was
   killed as collateral — failing at authentication and reading as the boundary
   holding.
4. This fallback.

Three of the four were found in a single sitting, on artefacts written days
earlier by someone who believed each one worked. **They share one shape: the
check reports success for a reason unrelated to what it guards.** That is worth
more attention than any individual fix, because the next one will also look
correct on the day it is written.

Practical form, when you write a probe: **name the exact signal that means pass,
never a negation.** "Not 200" and "4xx" are satisfied by the probe's own
precondition being absent. "401" is not.

### Invented here: a check that could not run must never report a verdict (2026-09-10)

**`grep` has three exit codes. Branching on two of them is a defect, not a
shortcut.**

| Exit | Means |
|---|---|
| 0 | match |
| 1 | no match |
| **2** | **could not run** — unreadable input, a resource failure, a fork that did not happen |

Whichever branch exit 2 lands on is what it silently becomes:

```bash
check || fail "..."      # exit 2 -> a violation that does not exist
if check; then ... fi    # exit 2 -> "clean". THE GUARD FAILS OPEN.
```

Both forms were live here on 2026-09-10. The first made
`lint_migration_header.sh` report `006_gate_function.sql: no '-- ===' banner
block` in CI — for a file beginning with the byte `-` and carrying a 58-line
banner. The second was in `lint_audit_log_columns.sh`, the guard for *no
identity-bearing column on `app.audit_log`*: a grep that failed to run would have
reported no forbidden column found.

**The rule.** In a shell guard, prefer a form with no third outcome at all —
bash `case` matching forks nothing, pipes nothing, and cannot fail to run. Where
a check must genuinely read a file, separate the codes by hand and make anything
other than 0 or 1 **fatal and loud**:

```bash
st=0; grep -qF "$needle" "$f" || st=$?
case "$st" in
    0) ;;
    1) fail "..." ;;
    *) echo "ERROR: grep exited $st on $f -- the check did not run" >&2; exit 2 ;;
esac
```

Banned mechanically by `scripts/lint_grep_exit_codes.sh` — **but read what that
covered before you rely on it.** Until 2026-09-10 that guard matched
`<writer> | grep -q` only: PIPED, and QUIET. The example directly above is
neither, so this sentence claimed coverage of the exact form it sits underneath.

`-q` was never the point — it suppresses output, while the three exit codes are
grep's regardless. `if out=$(grep -nE ... "$f"); then` fails open exactly as
`if grep -q ...; then` does, and it is the form these scripts actually used.
**Seven live instances were found on 2026-09-10, none of them quiet**, including
`scripts/lint_no_service_role_in_bundle.sh` (the guard against a service-role key
reaching a browser bundle) and `scripts/lint_no_secrets.sh` (the secret scan).
Both failed OPEN. `|| true` is the same defect wearing a different face: it
swallows exit 2 along with exit 1.

The guard now bans any grep in a branch position — `if`/`elif`/`while`/`until`,
`&&`, and `||` to anything but a status capture — over every shell script in
`scripts/`, not only the lints. **Six of the seven were found by inspection; the
seventh was found by the extended guard**, on a line the hand sweep's own regex
was too narrow to see.

The lesson is not about bash: a sweep whose completeness is never checked is a
mechanism present and not reaching, one level up from what it sweeps for.

**Why this is the same finding as the four before it.** *A check reporting
success, or failure, for a reason unrelated to what it guards.* The phantom
links, the `-o /dev/null` rotation probe, the `$ANON_KEY` curls, the dead-key
fallback — and now a guard whose verdict did not come from an executed check.
**Fifth instance. It is a category, not a run of bad luck**, and the practical
defence is always the same: name the exact condition that means pass, and make
every other outcome loud.

### Invented here: a reason given for an instruction is a premise — verify it before acting on it (2026-09-14)

**When an instruction arrives with a reason, the reason is checked before the
instruction is acted on.** A reason of this kind is anything the instruction
rests on: a line number, a step or section it names, a mechanism, a claim about
what a file contains, a count. **When the reason does not hold, say so
explicitly — even when the instruction survives on other grounds — and record
the reason that actually holds.**

**Why this is a rule and not a courtesy.** A right instruction resting on a false
premise is luck. It stops being lucky the moment the premise becomes
load-bearing, because the next decision reuses the *reason*, not the
instruction. This is Clause 5's failure mode applied to instructions: a
justification that is present and does not reach.

**Six instances on 2026-09-14 alone**, described by shape, not by who gave them:

1. A fix to ten runbook lines, justified by the lines being in a step that
   contained no shell blocks at all.
2. A rule to unset a credential, aimed at an export that did not exist.
3. A causal story for why a defect missed a run — for a defect written after
   that run.
4. A ruling that would have silently reversed a recorded `noindex` its author
   did not know about.
5. A withholding mechanism the schema does not provide.
6. A citation to an "existing" list that did not exist.

In four of the six, the instruction survived: the first three, and the sixth,
where the list was created. **In none of them did the stated reason survive.**

**The first premise this rule tested was the one in the instruction that created
it.** That instruction said five of these had been caught in a day, an uncounted
assertion about its own author's errors. Recounted under the rule, it is six.
That matters more than the six instances: it shows the rule does not depend on
the person applying it being the careful one.

**How to apply:**
- Read the cited line or section. Check the mechanism against the artefact.
  Recount any count.
- An "it is not there" finding gets §8's read-the-lines discipline and a
  known-present control, like any other absence.
- Report the mismatch before acting or alongside the action, never silently.
- **Do not loosen a rule because its stated reason failed.** Find the reason
  that actually holds and write that one down instead.

A human rule. It cites no enforcement artefact, and none exists (Clause 4).

### Invented here: a verification script runs under bash, strict, and is never pasted (2026-09-15)

**Every shell script in `scripts/` begins `#!/usr/bin/env bash` and runs
`set -euo pipefail` as its first command. It is invoked as `bash scripts/x.sh`
and never pasted into an interactive shell.** No exception list: a runner that
reports every failure captures each check's status (`rc=0; check || rc=$?`)
rather than switching `-e` off.

**Five verification failures came from the shell, each patched on its own:**
1. `#` in 33 runbook fences, which default interactive zsh does not treat as a
   comment;
2. grep returning zero matches for patterns holding `$`, `{` or `?`;
3. two test paths passed as one argument, because zsh does not word-split an
   unquoted variable — a neuter run that tested nothing;
4. and 5. an exit status read from `${PIPESTATUS[...]}` in zsh, empty both times.

**The mechanisms, because two were misattributed.** zsh does not set
`PIPESTATUS` at all (`${+PIPESTATUS}` is 0), so it printed empty whatever the
index; zsh's array is `pipestatus`, and it is 1-indexed, which is a second trap
for whoever reaches for it. Item 2 was not zsh: it was a `grep` shell function
defined by the agent tool's shell snapshot (a ugrep wrapper). A script run under
bash inherits neither.

**Why `-e` even in an aggregator.** Without it, a runner catches only the
failures it counts. A failed `cd`, a typo or a missing file between two checks
runs on silently — in `scripts/commit.sh`, on toward `git commit`.

**A limit of `-e`, observed on the day the rule was written:** a failing `$(...)`
inside an ARGUMENT, as in `echo "state: $(query)"`, does not abort. Assign a value
you depend on on its own line, where a failure does.

**Runbook fences are the exception by design.** They exist to be pasted, and are
verified by interactive paste instead.

Enforced by `tests/compliance/shell_pin.test.ts`; the runners' capture-and-abort
behaviour by `tests/compliance/runner_aggregation.test.ts`. Neither can check
HOW a script is invoked: `zsh scripts/x.sh` ignores the shebang, and nothing in
a file can stop it.

### Invented here: confirm the plant mutated THE PATH UNDER TEST, not just the file (2026-09-21)

The 2026-09-09 entry above requires confirming a plant actually mutated the
artefact before concluding the guard missed it. **That is necessary and it is not
sufficient.** A plant can change the file, pass a byte-level `cmp`, and still
leave the executed path untouched — at which point the guard correctly reports
nothing wrong, and the evidence looks exactly like a hole.

Observed 2026-09-21, planting R-2026-09-20-33 B4's widened `try` against
`serveBedsCached`. The plant inserted the origin read inside the `try` but
**after an early `return`**, on a branch the planted cache exception skips
entirely. The file differed; the exercised path did not. The leg passed, and the
first reading was *the load-bearing plant does not discriminate* — a conclusion
about the test, drawn from a defect in the plant.

**The rule:** a PLANT leg names the line it expects to execute differently, and
the confirmation is that the behaviour changed, not that the bytes did. Where the
plant targets a branch, assert the branch was reached — a call count, a logged
message, a recorded key — rather than inferring it from the diff.

**What it cost to get right, and what it bought.** Re-planted correctly, in two
realistic shapes, the leg reds as designed. It also produced a finding the
behavioural plant could never have produced on its own: **`serveBeds` is total** —
it catches its own exceptions and always returns a `Response` — so a widened
`catch` that merely re-runs it is invisible to every behavioural assertion in the
block, and is named as NOT ASSERTED rather than papered over. **Three widened
shapes, two caught and one uncatchable, is a more honest report than one plant
and a green.**

Conventions deliberately **not** ported, so nobody re-derives them by accident:

- The `requires_real_db` fixture gating: here, a `db` test that cannot reach the
  database fails rather than skipping (§6). The sibling skips locally and runs in
  CI; this repository's `db:reset` makes a local run cheap enough that skipping
  is not worth the ambiguity it buys.
- Coverage thresholds. The sibling carries `--cov-fail-under`. Coverage on a
  repository that is almost entirely SQL and guards would measure the wrong
  thing, and a number nobody believes is worse than no number.
- The `sop-patches/` two-party rationale machinery. One implementer; nothing here
  could discharge it.
