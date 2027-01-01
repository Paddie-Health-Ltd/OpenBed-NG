# Runbook — Creating the hosted Supabase project

**This is a hand checklist. Nothing in this repository can enforce any of it, and
that is why it is written down rather than tested.**

Several properties this system depends on live in the Supabase dashboard, not in
the schema. A test claiming to verify them would be phantom enforcement
(`.claude/rules/code-pipeline.md`, Clause 4). Each step below says what the local
suite *does* cover, so the gap is visible rather than implied.

Work through this in the order printed. **Step 0 comes before the first push, and
steps 1 and 2 cannot be undone later.**

---

## Run them in this order

**The order printed below IS the instruction.** This file previously ran
1, 2, 3, 4, 5, 3b, 4b, 5b, 6, 7, 8 while its own header said *"Work through this
in order"* — so `3b. Backups and PITR — confirm BEFORE any real data exists` sat
after what was then §5, and anyone working top to bottom did backups last. That
is the one ordering the section exists to prevent. **A runbook is read under
pressure by someone who did not write it**, and no amount of in-section prose
outranks the sequence it is printed in.

Each heading keeps its old identifier as *(was §N)* so earlier references still
resolve — `tests/setup/auth.ts` and the sprint kickoff both cite "§5b", and a
kickoff is a historical record that does not get rewritten.

| # | Step | Why here |
|---|---|---|
| P | Prerequisites — `psql` on PATH | Steps 5, 6, 8 and 10 need it, and it is never on PATH by default. |
| 0 | Repository settings (GitHub) *(was §8)* | Its own text: "Do these BEFORE the first push." |
| 1 | Region *(was §1)* | Fixed at creation and cannot be changed. |
| 2 | Exposed schemas *(was §2)* | The security boundary, and irreversible in practice once clients exist. |
| 3 | Auth session bounds *(was §9)* | A dashboard setting that must be in force before the first ward signs in. |
| 4 | Backups and PITR *(was §3b)* | Its own title: BEFORE any real data exists. Switching it on after the apply that needed it is too late. |
| 5 | Apply migrations *(was §3)* | Needs everything above it. |
| 6 | Verify the boundary by hand *(was §4)* | Its own text: run immediately after the apply. |
| 7 | Postgres version, recorded *(was §4b)* | Recorded alongside the apply. |
| 8 | Append-only on the hosted role graph *(was §5)* | Needs the migrations applied. |
| 9 | Magic-link single-use *(was §5b)* | Needs hosted auth reachable; independent of the tables. **Partly closed 2026-09-14**; the remainder needs custom SMTP. |
| 10 | Realtime publication *(was §6)* | The publication is created by the migrations. |
| 11 | Keys *(was §7)* | Storage hygiene; no dependency, last because nothing waits on it. |
| 12 | Operating: H3, H5, H6, the operator, facilities, withdrawal, erasure | Needs everything above; facility creation needs step 4b CLOSED on every row. Written by PR 3.4b-app C. **H3, H5 and H6 ran on 2026-09-25; step 4b reads CLOSED since 2026-09-25.** Facility creation waits on the one remaining hosted gate, CJ-2, **and** on every open item in the decision record with the trigger "before facility one" (the checklist at 12.4 step 1) (R-2026-09-25-113, -115, -116). *Restated 2026-09-25;* until then this cell ended "NOT YET RUN." |

### Read the rotation runbook before step 6

**Before running the hand curls in step 6, read
[`runbook-key-rotation.md`](runbook-key-rotation.md) § "Verifying a rotation —
a rotation you have not probed is a claim".** That section holds the rule
step 6 depends on — *name the exact signal that means pass, never a negation* —
and this runbook cites it only from step 11, long after the curls have been run.

**Not for ordering reasons, and the difference matters enough to write down.**
It was suggested that the legacy-key probe must run BEFORE the apply because a
live key starts returning 404 once the tables exist. **It is the other way
round, and the probe works in both states**, because PostgREST answers 401
ahead of any schema lookup:

| | dead legacy key | live legacy key |
|---|---|---|
| **before** the apply | 401 | 404 with `PGRST205` |
| **after** the apply | 401 | 200 |

What fails before the apply is a *"not 200"* checkbox, which passes on the 404
that means *the key is alive and you tested nothing*. The rotation runbook
already says exactly that and already forbids it. **A wrong reason is a false
fact even where the conclusion holds**, which is the point §4 of
`.claude/rules/test-conventions.md` makes about the region pin, so the corrected
version is recorded here rather than the ordering claim.

---

## P. Prerequisites — do this in every new shell

**`psql` is not on PATH, and that has now cost two sessions.** On the machine
these steps are run from, it is Homebrew's **keg-only** `libpq`, which Homebrew
deliberately does not link onto PATH. A bare `psql` exits 127 (command not
found), and a step that chains on it proves nothing.

The second command is a stop condition: it must print a version. Recorded
2026-09-13: `psql (PostgreSQL) 18.6`.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql --version
```

Anything other than a version line — stop. Do not run step 5, 6, 8 or 10 until
it prints one. The client version this project was applied through is recorded
in step 7.

### EVERY BLOCK THAT NEEDS `psql` CARRIES THE FIRST LINE ITSELF (R-2026-09-22-52)

**The `export PATH` line above is repeated as the first line of every fenced block
in this runbook that invokes `psql`, or that invokes `scripts/run_migrations.sh`,
which invokes `psql`.** It is idempotent: running it in a shell that has already
had step P costs nothing and changes nothing.

This is the rule this document already applies to credentials — *each block that
needs one reads it itself rather than inheriting it from an earlier step* — extended
to the one other thing a block inherits from the shell it is pasted into. **Step P
remains where the version check lives and where the reason is explained**; what the
blocks carry is the one line, not the check.

**WHY, and it is an observation rather than a precaution.** On 2026-09-22, applying
migration 018, the founder pasted step 5's pre-apply block into a fresh shell and got
`zsh: command not found: psql`, twice, before any database was read. Nothing reached
the database and nothing was at risk — but the failure was the shell's bare message,
not this project's. **`scripts/run_migrations.sh` has a named stop condition for
exactly this** — `ERROR: psql not on PATH. Install postgresql-client, or set
OPENBED_PSQL.` — and **none of the direct `psql` blocks had one**, which is why the
block that bypasses the runner is the one that failed rawly. Sixteen blocks are
governed; fifteen needed the line.

**THE PATH IS MACHINE-SPECIFIC and this is the only place that decides it.**
`/opt/homebrew/opt/libpq/bin` is Homebrew's prefix on **Apple silicon**; an Intel
Mac uses `/usr/local`, and a Linux host has `psql` on PATH already or installs
`postgresql-client`. **A different machine changes step P and the governed blocks
together** — `tests/compliance/runbook_psql_path.test.ts` derives the expected line
from this block, so editing it here reds every block that still carries the old one,
rather than letting the two drift.

### Every bash block in this runbook holds commands only

**No `#` comment appears inside a bash block, and none may be added.** In an
interactive zsh -- the macOS default shell -- `#` does not start a comment
unless the `interactivecomments` option is set, and it is off by default. A
pasted comment then runs as a command named `#`; words after a `;` in it run as
further commands; backticks in it execute; and **an apostrophe in it opens a
quote that silently swallows every real command after it.** Observed on
2026-09-14 by pasting each of the 33 comment lines these two runbooks carried
into `zsh -f -i`, with `interactivecomments` switched on as the counter-control:
all 33 misbehaved. **The worst was an apostrophe** — `step 2's`, added in #16
on 2026-09-13 — that stopped step 6 check (a) 2's loop from running at all:
**1 curl call where 6 are written**, and a vacuous "no 200". It was live on
`main` from 2026-09-13 21:28 until #18 removed it at 2026-09-14 09:48, and it
post-dates the founder's recorded step 6 run. Every explanation now sits in the
prose above its block.

**Do not "fix" this by turning `interactivecomments` on.** It is a remembered
step: a new terminal reintroduces every defect, and it makes a comment inside a
block look safe to add back.

### No bash block holds a `!`

**No line of a bash block under `docs/` contains `!`, and none may be added**
(R-2026-09-28-148 DX-2). zsh's history expansion is on by default, and a pasted `!`
is rewritten before the line runs. Double quotes do not stop it. Observed on hosted
run 1 of "025 and 026's apply", 2026-09-28: fence A's second reading held `!~` inside
a double-quoted `psql -tAc` string, the founder's zsh replaced it with a word from its
history, and psql refused the line. It only read, so nothing was written. A negated
match is written `not (x ~ '…')`. `tests/compliance/runbook_no_history_expansion.test.ts`
refuses a `!` in any shell block under `docs/`, and names any block that genuinely needs
one in its allow-list, with a reason. There is none.

### Every block that reads a credential removes it again

A block that reads a secret into the shell -- the Supabase personal access
token, the database connection string, or a link or session token (step 9) --
**ends with `unset`**, and each
block that needs one reads it itself rather than inheriting it from an earlier
step. A credential left exported lives for the rest of the terminal session, and
a personal access token outranks `service_role`.

**Not yet true of steps 1 and 4**, recorded rather than implied: both pass
`$SUPABASE_ACCESS_TOKEN` straight into curl's arguments, where the process list
can show it, and neither says how the token is set or removed. They are open
items for the `scripts/` survey, not examples to copy.

### A block that reads a value is pasted alone (R-2026-09-28-150 DZ-3)

**Paste the connection line ALONE. Give it its value at its prompt, silent for a secret.
Then paste the command block.** Every block in these runbooks that reads a value -- a
connection string, a key, an address, an id -- is now two fences:
- **The connection line**, one line and nothing after it, such as
  `export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL`.
  A line that reads several values waits for them in the order its step lists.
- **The command block**, the next fence, which ends with `unset` naming every value the
  connection line read. Where it calls `psql`, it still carries step P's PATH line itself
  (R-2026-09-22-52): the connection line carries it too, and running it twice changes
  nothing.

**WHY.** On hosted run 1 (2026-09-28), "the pasted read -rs swallowed a line"
(R-2026-09-28-149 DY): when a block holding a `read` and then commands reaches the shell
line by line, `read` takes the NEXT pasted line as its value. The command that should have
run is swallowed, and the ones after it run with a command's text for a connection
string. Read locally on 2026-09-28 under a pseudo-terminal, with fence A of "025 and 026's
apply":
- **the old one-block shape:** with bracketed paste on, `0`, `0`, `1`. Pasted line by line,
  `read` took the first `psql` line as the connection string, that reading never ran, and
  the next two failed with `psql: error: missing "=" after "psql" in connection info string`.
- **the two-fence shape:** `0`, `0`, `1` with bracketed paste on and line by line, and the
  value unset afterwards in both.

So the rule holds whichever way a terminal delivers a paste, and nothing depends on a
terminal setting. A plain `read -r` swallows a line the same way, so it follows the same
rule. `tests/compliance/runbook_read_pasted_alone.test.ts` refuses a line after a `read` in
any shell block under `docs/`, and a command block that does not unset what its connection
line read.

**Read the screen, not the shell's status** (R-2026-09-28-152 EB-3 b). A command block
ends in its `unset`, so the shell reports success whatever `psql` did: a psql `ERROR` on
screen is the failure, and the block's later lines still run after it. 12.4 step 6b lists
the facility's wards in the database's category order, which is not alphabetical, so
check that every ward is there rather than their order.

### A stop condition and the action it gates never share a fence

**This was the most serious defect #18 fixed — more serious than the comments.**
Step 5's dry run is a stop condition: its `WOULD APPLY` lines must name exactly
the migration files not yet applied, or stop. Until 2026-09-14 it sat in the same block as the apply, so pasting that
block ran the apply immediately after the dry run, before anyone could read the
count. **The runbook declared a stop condition, and its own formatting defeated
it.**

**The rule, which is checkable:** a command whose output is a stop condition,
and a command that acts on the hosted project only if that condition passes, are
never in the same bash block.
- A block may still print its own verdict (`STOP`, `PASS`, `FAIL`), as step 2's
  probe and step 6's key guards do, **provided nothing after the verdict in that
  block changes hosted state.**
- Checked on 2026-09-14 against every stop condition in both runbooks: step P's
  `psql --version`, step 5's dry run, step 2's probe and step 6's two key guards
  all comply. Step 9's key guard, added later the same day, complies too: its
  only other command is a read-only GET, and the link request and the verify
  are separate blocks.

---

## 0. Repository settings (GitHub, not Supabase)  *(was §8)*

### Do these BEFORE the first push

- [x] **Secret scanning with push protection ON.** This is the *prevention*
      control, enforced server-side by GitHub at push time; the `secret-scan` CI
      job is only *detection*, and runs after a push has already been accepted.
      Enable it **before** the first push, not after — this repository is already
      public, and switched on afterwards the largest push in the project's
      history is the one it never saw.

      Verified enabled 2026-09-10 via the repository API: `secret_scanning`,
      `secret_scanning_push_protection`, `secret_scanning_ai_detection` and
      `secret_scanning_non_provider_patterns` all `enabled`.

      **NOT ASSERTED ANYWHERE, and this class has NO VERIFIED CONTROL.** Being
      enabled is a configuration fact, not evidence that it blocks anything.
      `non_provider_patterns` — the path a Postgres connection string falls
      under — is heuristic, and its behaviour on any particular string is not
      predictable from the setting being on. So what stands between a
      credential-bearing commit and this public repository is two UNVERIFIED
      layers: push protection, never observed blocking anything, and a detection
      job that runs after the push was already accepted.

      On 2026-09-10 a password-bearing Postgres URL in a new test file was
      caught by `scripts/lint_no_secrets.sh` — whose verdict the commit sequence
      then stepped over, because it chained `git commit` after a `grep` of the
      output. **What actually caught it was a person reading.**

      **That sentence previously read "`scripts/gate.sh` now makes a local
      verdict binding", and it was false.** It happened AGAIN the same day,
      after `gate.sh` existed: the gate ran, printed `FAILED`, and `git commit`
      sat on the next line rather than after `&&`. A verdict something else must
      remember to consume is not binding, which is the finding this repository
      keeps making about its own guards. `scripts/commit.sh` now runs the gate
      and commits only on exit 0, so there is no second step to order — and its
      header, like `gate.sh`'s, says it is not a control: a bare `git commit`
      bypasses it completely.

      Two read-only probes were considered and neither closes this:
      the secret-scanning alert history is empty, which is equally consistent
      with *nothing was ever committed* and with *scanning is not reaching*; and
      a known-revoked provider-format token would establish only that provider
      patterns are blocked — already implied by the setting — while saying
      nothing about the heuristic path, and would put a deliberate
      secret-shaped string into a public repository's alert history to answer a
      question nobody asked.

      **Closes only on evidence of an actual block**, which cannot be
      manufactured without pushing a real secret to a public repository. That is
      the same rule this project applies to the merge-blocking probe: you do not
      establish a control by attempting the harm it prevents.

      **Re-read 2026-09-19, still enabled** (R-2026-09-18-17, R-2026-09-19-19):
      `gh api repos/Paddie-Health-Ltd/OpenBed-NG --jq .security_and_analysis`
      returned `secret_scanning_push_protection: enabled`, with
      `secret_scanning`, `secret_scanning_ai_detection` and
      `secret_scanning_non_provider_patterns` also `enabled`. A ruling that day
      proposed enabling it as a new step; this entry already recorded it done,
      and the API agreed (method note 19). **Enabled is not coverage** (method
      note 18): it has still never been observed blocking anything here.

- [ ] **OWED to the founder — which Supabase key formats push protection
      covers. A DOCUMENTATION check, never a push test** (R-2026-09-19-19 B3).
      From GitHub's list of supported secret-scanning patterns, record SEPARATELY
      for each of the two formats this project uses whether it is covered by
      push protection:
      1. the short-string keys, `sb_secret_…` and `sb_publishable_…`;
      2. the legacy service-role JWT.

      They may differ. Supabase's partner entry predates the short-string
      format, and Supabase's own API-keys documentation makes no scanning claim
      for it. Record what the list says, with the date read; do not infer one
      format's coverage from the other's.

      **Why not a push test.** A block would prove coverage, but a non-block
      proves nothing: partner patterns commonly check entropy or a checksum, so
      a fabricated key may pass for reasons unrelated to coverage. And the
      fabricated string then sits in a public repository's history needing
      removal. The documentation check is deterministic both ways and leaves no
      residue. A push test given on 2026-09-19 was WITHDRAWN by R-2026-09-19-19
      B4. If it was already run: a block stands as positive evidence and is
      recorded here; any other outcome, delete the branch it was pushed on and
      confirm `main` does not contain the string.

      The in-repository backstop for credential FILES is the location check in
      `scripts/lint_no_secrets.sh`, which reports after the push. It does not
      block, and it is not a substitute for this item.

- [ ] **Branch protection on `main`, requiring exactly these SEVEN checks:**
      `repo-lint`, `migration-lint`, `compliance-tests`, `db-tests`,
      `bundle-guards`, `secret-scan`, `golden-path`.

      **CORRECTED 2026-09-10 — it said SIX and listed six.** `golden-path` was
      added when the frontier ratchet landed, and a runbook that names the
      required set WRONGLY is worse than one that says "see the settings",
      because this list is what gets used to restore protection after an
      incident. `golden-path` runs the Gate 2 decomposition against a real stack
      and gates on the ratchet; without it in this list, a restore would quietly
      drop the only check that proves the golden path still runs.

      **The required-check names must equal `ci.yml`'s job names AS A SET, and
      this is the item most likely to be wrong.** GitHub matches required checks
      by NAME STRING. A job that exists, runs, goes red and is simply not on the
      required list is a **vacuous gate — the merge proceeds**. This is the same
      `set(parsed) === set(table)` discipline the test suite applies to column
      lists, applied to a GitHub setting that no test can reach.

      Derive both sides and compare, rather than trusting either:

      What CI actually defines:

      ```bash
      node -e "const y=require('js-yaml');const f=require('fs');\
      console.log(Object.keys(y.load(f.readFileSync('.github/workflows/ci.yml','utf8')).jobs).sort().join('\n'))"
      ```

      What `main` actually requires:

      ```bash
      gh api repos/Paddie-Health-Ltd/OpenBed-NG/branches/main/protection \
        --jq '.required_status_checks.contexts | sort | .[]'
      ```

      *(Six is the count of CI JOBS. Seven is the count of security GATES
      demonstrated red on demand — they live across these six jobs. Do not
      require a seventh check name; there is no seventh job.)*

- [ ] **"Do not allow bypassing the above settings" ON.** Easy to miss on a solo
      repository and the one that matters most there: a single implementer who is
      also repository admin makes every gate advisory for the only person who will
      ever hit one.

      ```bash
      gh api repos/Paddie-Health-Ltd/OpenBed-NG/branches/main/protection \
        --jq '{enforce_admins:.enforce_admins.enabled}'
      ```

- [x] **Verified 2026-09-09 that a red required check produces `BLOCKED`.**
      A/B/A on PR #1 with settings held constant: six green -> `CLEAN`; two red ->
      `BLOCKED`; six green -> `CLEAN`. All six checks had REPORTED in every state,
      so this is not the checks-pending case.

      **Keep this claim at the strength of the evidence.** What was observed is
      GitHub's *computed* `mergeStateStatus`, together with `enforce_admins: true`
      verified independently above. It is **not** a merge attempt that was
      refused. Do not close that gap by attempting a merge while red: the only way
      to observe an actual refusal is to try the thing whose failure mode is
      landing a known-bad commit on `main`. Computed status plus verified
      `enforce_admins` is the correct stopping point.

- [ ] Private vulnerability reporting enabled (referenced by `SECURITY.md`)

**Covered by tests: nothing, and for the same reason as the region (step 1).**
Reading branch protection needs a token in CI, in a public repository. Assertable,
declined on credential-surface grounds, verified here with the commands above so
it is re-derivable rather than trusted.

---


## 1. Region — `eu-west-1`. **DISCHARGED 2026-09-09.**  *(was §1)*

**Corrected 2026-09-09. This runbook previously said `af-south-1` (Cape Town),
and that value was never achievable: Supabase has no African region.** Its list is
Asia Pacific, North America, Europe and South America. `af-south-1` is an AWS
region name that Supabase does not offer, so the original pin was a spec citing
something that does not exist. Recorded here so nobody re-derives it.

**Verified, not assumed** (2026-09-09, <https://supabase.com/docs/guides/platform/regions>):
Supabase offers 17 regions — `us-west-1/2`, `us-east-1/2`, `ca-central-1`,
`eu-west-1/2/3`, `eu-central-1/2`, `eu-north-1`, `ap-south-1`,
`ap-southeast-1/2`, `ap-northeast-1/2`, `sa-east-1`. **None is in Africa.**
`eu-west-1` is West EU (Ireland).

**The region is fixed at creation and cannot be changed.** Moving means a new
project and a data migration with an outage in the middle — so the pin still
matters, it simply had to be a region that exists.

### Verification — a probe, not a dashboard glance

Re-derivable by anyone with a management token. Do not read this off the
dashboard; read it from the API, so the answer is evidence rather than a memory.

This prints the full project objects. Read region, status and Postgres version
off the output rather than through a field path this runbook guessed at.

```bash
curl -s -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  https://api.supabase.com/v1/projects | jq .
```

*The endpoint returns `V1ProjectWithDatabaseResponse`, so `region` and `status`
are top level and the Postgres version sits inside a nested database object. The
exact key was **not** verified when this was written, which is why the command
above prints everything instead of asserting a path. If you pin a `jq` filter
later, confirm the field names against the response first — a runbook step that
fails on a wrong path is a step people stop running.*

**Result on file:**

```
project : OpenBed NG
ref     : klrlpxysjsjpdkeqdhvl
region  : eu-west-1
status  : ACTIVE_HEALTHY
postgres: 17.6.1
verified: 2026-09-09, Supabase Management API
```

- [x] Project exists in `eu-west-1`, verified via the Management API on 2026-09-09

**Covered by tests: nothing, and the reason has changed.** It is *not* that the
region is unreachable from the repository — a test could call the Management API
above. It is that doing so needs a management token in CI, in a public
repository, for a class of credential the SOP says cannot be rotated quietly.
**Assertable, declined on credential-surface grounds, verified here instead.**

### What did NOT survive the correction, and one thing that never held

The original entry justified the pin as *"keeps the data on the continent, which
is materially easier to defend under NDPA s.41 transfer rules."*

- **"On the continent"** is now false, and was unachievable for any Supabase region.
- **The s.41 leg never followed from the geographic claim in the first place.**
  NDPA s.41 turns on Nigeria versus not-Nigeria, not Africa versus not-Africa —
  **Cape Town was as much a cross-border transfer as Dublin.** That sentence was
  doing rhetorical work rather than legal work when it was written. Do not read
  the correction as losing a protection: there was none to lose.
- **Whether `eu-west-1` is defensible under s.41 is a CLCO question and is
  deliberately not answered here.** It attaches only to the residue — role
  addresses in `auth.users` and one facility contact — which is the *same* single
  open CLCO item already on file, not a new thread.

---


## 2. Exposed schemas — `public` and `graphql_public` ONLY  *(was §2)*

Dashboard → Settings → API → Exposed schemas. **`app` must not appear.**

This is *the* security boundary. Every base table lives in `app`, and its absence
from this list is what makes PostgREST refuse with `PGRST106` before any RLS
policy is even consulted. Decision A3: RLS is the second line, not the only one.

- [x] Exposed schemas is exactly `public, graphql_public` — **discharged by probe,
      2026-09-13, project `klrlpxysjsjpdkeqdhvl`.** Not read off the dashboard:
      the live project states the list itself. Step 6 check (a) 1, under the
      publishable key, returned HTTP 406 with a `PGRST106` body carrying

      ```
      hint: "Only the following schemas are exposed: public, graphql_public"
      ```

      That hint is PostgREST reporting its own `db-schemas`, so it is the hosted
      setting, observed. Re-derive it by re-running step 6 check (a) 1 and
      reading the `hint` field.
- [x] `extra_search_path` does not include `app` — **DISCHARGED BY PROBE,
      2026-09-13, project `klrlpxysjsjpdkeqdhvl`.** The founder's run of the
      caller below printed, verbatim:

      ```
      db_extra_search_path = public, extensions
      PASS: app absent from db_extra_search_path
      ```

      **`public, extensions` is the Supabase default: nothing in this project
      ever set it.** So this PASS records an untouched default rather than a
      deliberate configuration, and a later change to that setting in the
      dashboard would not announce itself anywhere in this repository.

      How this box came to be discharged, kept because the wrong routes are
      tempting: the step 6 404s did not close it. PostgREST's configuration
      reference says of
      `db-extra-search-path`: *"These schemas tables, views and functions don't
      get API endpoints, they can only be referred from the database objects
      inside your db-schemas."* So a bare-name request (step 6 check (a) 2)
      returns 404 **whether or not** `app` is in that list — the five 404s on
      2026-09-13 look identical in both states and cannot discharge this box.
      The session `search_path` observed for `postgres` that day was
      `"$user", public, extensions`; that is a **different setting** and is
      recorded as context only, never as this checkbox's evidence.
      **The probe that does discriminate reads the setting itself, and the
      obvious way to run it is dangerous.** The setting is served by the
      Management API endpoint `GET /v1/projects/<ref>/postgrest`, which returns
      the **whole** PostgREST configuration. Per Supabase's own OpenAPI schema
      (`PostgrestConfigWithJWTSecretResponse`, read 2026-09-13) that response
      includes **`jwt_secret`**.

      > **⚠ NEVER RUN A BARE CURL AGAINST THAT ENDPOINT, AND NEVER PASTE ITS RAW
      > RESPONSE ANYWHERE** — not into a chat, a transcript, an issue, a PR, or a
      > terminal you will copy from. A JWT secret is a signing credential: treat
      > it exactly as the `service_role` key, because holding it can allow minting
      > tokens the project accepts. This is the 2026-09-09 incident — a bare
      > `api-keys` call dumped the `service_role` key into a session transcript
      > and forced a rotation — replayed at a different endpoint.
      >
      > - **The probe reads exactly ONE field, `db_extra_search_path`, and prints
      >   nothing else.** The filter lives inside a script, so the bare call is
      >   written nowhere in this repository's documentation — the same structural
      >   move as the publishable-key script in step 6, for the same reason.
      > - **Use `scripts/get_extra_search_path.sh`, and nothing else.** It
      >   selects the one field by name from a checked JSON object, prints that
      >   value or nothing, and reports every failure in its own words with a
      >   non-zero exit. The token goes to curl on stdin, never in argv.
      >   `tests/compliance/get_extra_search_path.test.ts` plants a canary in
      >   every other documented field — `jwt_secret` included — and asserts none
      >   reaches stdout or stderr. **Do not improvise the call by hand, and do not
      >   add the bare call to this document.**

      **The caller refuses an empty value before judging anything**, for the same
      reason step 6 refuses an empty key: a script that fails inside `$( )` leaves
      the variable empty and the shell carries on. The pass signal is named, never
      a negation.

      The first line waits silently for the token: paste it and press Enter.
      Never put it inline, where it would land in shell history. **The last line
      removes it from the shell.** A personal access token outranks
      `service_role`, and nothing after this block needs it.

      ```bash
      read -rs SUPABASE_ACCESS_TOKEN && export SUPABASE_ACCESS_TOKEN
      ```

      Paste the line above on its own, and give it its value at its prompt. Then paste:

      ```bash
      ESP="$(bash scripts/get_extra_search_path.sh)" || ESP=
      case "$ESP" in
        "") echo "STOP: no db_extra_search_path value. Read the script's own message above. Do not tick." ;;
        *)  norm=",${ESP:?no value -- refusing to judge},"
            norm="${norm//[[:space:]]/}"; norm="${norm//\"/}"
            echo "db_extra_search_path = $ESP"
            case "$norm" in
              *,app,*) echo "FAIL: app present in db_extra_search_path" ;;
              *)       echo "PASS: app absent from db_extra_search_path" ;;
            esac ;;
      esac
      unset SUPABASE_ACCESS_TOKEN
      ```

      Tick this box only on the line `PASS: app absent from db_extra_search_path`,
      and record it with the printed value and the date. **If the script refuses
      with `db_extra_search_path is present and EMPTY`**, an empty list cannot
      contain `app` — but it is refused because empty output is also what a broken
      filter produces, so record that message itself as the result rather than a
      PASS line. **Any other STOP: do not tick.**

      **THE FIRST RUN WAS A STOP CONDITION, AND IT PASSED ON 2026-09-13.** The
      script's fixture is taken from Supabase's documentation, not from a captured
      response — the exact setup under which `scripts/get_publishable_key.sh`,
      cited as the sanctioned method for four days, was wrong at the first pipe on
      its first execution. This time the documented shape matched the real
      response. What that does and does not confirm is recorded in the script's
      own header. **The rule stands for any future first run**, after a change to
      the script or to Supabase's API: if it exits non-zero, that is an assumption
      failing. Stop and report it as such. **Do not work around it** — no
      hand-written call, no edited filter, no bare curl against the endpoint.

**Covered by tests: partially, and only locally.** The control is three parts and
only two are automatable:

| Part | Where |
|---|---|
| A live anon request for `app` is refused with `PGRST106` | `tests/db/rls_anon_reachability.test.ts` — **local PostgREST only** |
| `supabase/config.toml` `[api] schemas` excludes `app` | `tests/db/config_drift.test.ts` — static |
| The **hosted** setting excludes `app` | **Recorded probe results, 2026-09-13:** the live `PGRST106` hint, `Only the following schemas are exposed: public, graphql_public`; and `scripts/get_extra_search_path.sh` reading `db_extra_search_path = public, extensions`, the untouched Supabase default (both above). Hand probes, not tests |

---


## 3. Auth session bounds — the ward-identity guarantee  *(was §9)*

Dashboard -> Authentication -> Sessions.

- [ ] **Time-box user sessions** enabled, set to **24 hours**
- [ ] **Inactivity timeout** enabled, set to **8 hours**

**This is not hardening, it is a load-bearing product decision.** The
ward-identity memo resolved revocation in the CTO's favour *because* short
sessions make an offboarding SOP unnecessary: access follows **physical control
of the ward handset**, and a nurse who no longer holds it loses access by
default with no revocation step anyone has to remember. The COO's alternative --
an SOP a Nigerian clinic files a leaver notification under -- was rejected as one
that would not run. **If these bounds are not set, the thing that was dropped in
their favour is not in force, and nothing in the product would say so.**

Until 2026-09-11 the local `[auth.sessions]` block was commented out and neither
bound was set. It is now set in `supabase/config.toml`, and
`tests/db/auth_refresh_live.test.ts` proves BOTH bounds against the running
stack -- a session aged past `timebox` and one aged past `inactivity_timeout`
are each refused renewal, with distinct messages, and an hour-old session still
renews. **That covers the local stack only. This checkbox is the hosted half and
there is no test that can reach it.**

*Added 2026-12-27 (R-2026-09-30-228 HA): these two dashboard settings exist only on the Pro plan.
Migration 033 applies the same two limits from inside the database, every five minutes, so that
they hold on the Free plan too (`tests/db/session_limits.test.ts`). While the plan is Pro, both
are in force and this checkbox still stands.*

### The 25-hour nuance, because the memo does not state it

**The bound governs RENEWAL, not the token already in the handset.** An access
token minted before the session hit its time-box stays valid until its own
`exp`. Measured on 2026-09-11: PostgREST answered **200** to a token from a
session 30 hours old. So the real worst case is `timebox` **plus** `jwt_expiry`
-- **25 hours**, not 24. Shortening `jwt_expiry` shortens that tail and costs a
refresh round trip per hour of use; it has not been done, and the number is
written here so the decision is made with it rather than around it.

**Covered by tests: the local-integration leg only, against GoTrue v2.196.0.**
The hosted setting is a dashboard value with no in-database representation.
Supabase can upgrade hosted auth at any time and without notice, while the CLI
pins the local version. On 2026-09-14 hosted reported the same v2.196.0 (step 9).
That is a snapshot the next hosted upgrade silently invalidates, and it says
nothing about the hosted session-bound **values**, which remain this step's.

### Sign-ups off (H2, R-2026-09-24-92 BT-2 d, R-2026-09-24-93 BU-1 c)

**Run on 2026-09-25** by the founder from a checkout at `06fe479`, each step read back
by Cowork (R-2026-09-25-106). All four read as they must; the readings are in the
checkbox at the end of this section. The steps are kept below as the procedure that was
run. *Restated 2026-09-25 (R-2026-09-25-106).* Until then this read "NOT YET RUN. A
founder step, and only after PR 3.4b-app A.2 has merged on a PASS."

From A.2, `scripts/provision_ward_account.mjs` makes every login a CONFIRMED user
through the admin API, so an open sign-up has no legitimate caller. Until this step
runs, sign-ups stay on: an address can create an Auth user, but with no
`app.ward_account` row it gets `NOT_A_MEMBER` (the accepted interim risk, BT-2).
Cowork reads each step back before the next.

**The switch is "Allow new users to sign up", and ONLY that one.** Do not touch the
Email provider's own toggle: turned off, it disables email sign-in outright, and
every ward, confirmed or not, is answered `422 email_provider_disabled` (observed
locally for PR A). The local equivalent is pinned in `supabase/config.toml` by
`tests/db/config_drift.test.ts`.

**1. Read-back first: no active account may belong to an unconfirmed user.** With
sign-ups off, an unconfirmed user's own sign-in request is refused `422
signup_disabled`, so any such account would be locked out by step 2. Only a login made
before A.2 can be unconfirmed.

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -tAc "select count(*) from app.ward_account w join auth.users u on u.id = w.id where w.is_active and u.email_confirmed_at is null"
unset DATABASE_URL
```

**Stop condition:** `0`. Anything else: stop and report. Do not switch.

**2. The switch.** Dashboard -> Authentication -> Sign In / Providers -> **Allow new
users to sign up: off**. Save. Nothing else on that page changes.

**3. Read-back after.** Take the key exactly as step 6 does, then read the settings:

```bash
KEY="$(bash scripts/get_publishable_key.sh)" || KEY=
case "$KEY" in
  sb_publishable_?*) echo "key obtained" ;;
  *) echo "STOP: no usable publishable key. Do not run the read-back -- its answer now means nothing."; KEY= ;;
esac
```

```bash
BODY="$(curl -s --max-time 12 "https://klrlpxysjsjpdkeqdhvl.supabase.co/auth/v1/settings" -H "apikey: ${KEY:?no key -- refusing to read}")" || BODY=
case "$BODY" in
  *'"disable_signup":true'*'"email":true'*|*'"email":true'*'"disable_signup":true'*) echo "PASS: sign-ups are off and email sign-in is on" ;;
  *'"disable_signup":false'*) echo "STOP: sign-ups are still on -- the switch did not save" ;;
  *) echo "FAIL: the settings answer matches neither form -- report it, do not tick" ;;
esac
unset BODY
```

**4. The failing half.** An open sign-up for an address nobody has used must be
refused, and must create no user. Use a throwaway address on the reserved
`example.invalid` domain, which no mail server accepts:

```bash
PROBE="h2-probe-$(date +%s)@example.invalid"
echo "probe address: $PROBE"
curl -s --max-time 12 -o /dev/null -w "HTTP %{http_code}\n" -X POST "https://klrlpxysjsjpdkeqdhvl.supabase.co/auth/v1/otp" -H "apikey: ${KEY:?no key -- refusing to probe}" -H "Content-Type: application/json" -d "{\"email\":\"$PROBE\",\"create_user\":true}"
unset KEY
```

**Expected:** `HTTP 422`. Then count the users that address made. **Step P's PATH
line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -r PROBE; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -tAc "select count(*) from auth.users where email = '$PROBE'"
unset DATABASE_URL PROBE
```

(The first line waits for the probe address printed above: paste it and press Enter.
The second waits silently for the connection string.)

- **`0`, with HTTP 422:** PASS. Nothing was created, **because the switch worked**.
  Record both readings.
- **Anything else is STOP: the switch did not take,** and the request created a user.
  **Remove that user**, read the removal back, and record both with the reading:

  ```bash
  export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -r PROBE; read -rs DATABASE_URL && export DATABASE_URL
  ```

  Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

  ```bash
  export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "delete from auth.users where email = '$PROBE'"
  psql "$DATABASE_URL" -tAc "select count(*) from auth.users where email = '$PROBE'"
  unset DATABASE_URL PROBE
  ```

  The second count must read `0`. Then return to step 2: the switch is not in force,
  and nothing here may be ticked.

- [x] On 2026-09-25, H2 read back (the founder's terminal output from a checkout at `06fe479`, Cowork's reading, R-2026-09-25-106): step 1 `0` unconfirmed active accounts; step 2 "Allow new users to sign up" switched off and saved, the Email provider toggle not touched; step 3 `key obtained`, then `PASS: sign-ups are off and email sign-in is on`; step 4 probe `h2-probe-1790293376@example.invalid`, `POST /auth/v1/otp` with `create_user` true answered `HTTP 422`, and `auth.users` held `0` rows for that address. PASS: no user was created, so no removal step ran.

---


## 4. Backups and PITR — confirm BEFORE any real data exists  *(was §3b)*

Supabase Pro was chosen partly for backups. Verify the setting rather than the
plan: the first apply that *needs* a restore point is the first apply where
switching it on afterwards is too late.

```bash
curl -s -H "Authorization: Bearer $SUPABASE_ACCESS_TOKEN" \
  https://api.supabase.com/v1/projects/klrlpxysjsjpdkeqdhvl/database/backups | jq .
```

- [x] Daily backups enabled, and a backup listed
  - **Met on 2026-09-25** (R-2026-09-25-115). Read from the founder's dashboard
    screenshots by Cowork, not with the curl above. Database -> Backups -> Scheduled
    backups lists daily **physical** backups at about 06:55 UTC: 25 Sep 06:54:11, 24 Sep
    06:57:25, 23 Sep 06:57:50, 22 Sep 06:55:45, 21 Sep 06:54:35, 20 Sep 06:57:41,
    19 Sep 06:55:44, 18 Sep 06:57:09, and earlier. The tabs are Scheduled backups,
    Point in time, and Restore to new project (BETA).
- [x] PITR status recorded (Pro add-on; note whether it is on, rather than assuming)
  - **OFF, on 2026-09-25** (R-2026-09-25-115). The Point in time tab reads "Point in
    Time Recovery is available as an add-on". **The founder declines the add-on, on
    cost** (2026-09-25).
  - **The recovery point is therefore the last daily backup, so up to about 24 hours of
    writes can be lost.** In v1 that is operator data, recoverable from the signed
    originals, and ward status, which wards republish.
  - **Revisit:** at the first data-loss event, or when re-entering a day's operator
    writes stops being practical, on the founder's word.
- [x] **One backup restored, once, before facility one** (R-2026-09-24-74 BB-4).
  - **Met on 2026-09-25** (R-2026-09-25-115; the founder's dashboard, read by Cowork).
    The **25 Sep 06:54:11 UTC** physical backup was restored via "Restore to a new
    project" into `openbed-restore-drill` (eu-west-1). Click-to-ready took about 10
    minutes (the founder's estimate; exact times were not taken).
  - The same query was read on live and on the clone: `count(*)` and
    `max(applied_at)` of `app.schema_migrations`; the counts of `app.facility`,
    `app.ward_account` and `auth.users`; and `max(auth.users.created_at)`:

    | | migrations | last applied | facility | ward_account | auth.users | last user created |
    |---|---|---|---|---|---|---|
    | live | 23 | 2026-09-24 23:29:53.3062+00 | 0 | 1 | 2 | 2026-09-25 07:55:58.035448+00 |
    | clone | 23 | 2026-09-24 23:29:53.3062+00 | 0 | 0 | 1 | 2026-09-14 16:14:43.813421+00 |

  - **PASS: the clone equals live as at 06:54:11 UTC.** Every migration is present:
    022 and 023 were applied at 23:29:53 UTC on 24 Sep. The operator, created at
    07:55:58 UTC after the backup, is correctly absent. **The clone was then deleted**
    (founder-confirmed), because it held a copy of the Auth identities.
  - *Restated 2026-09-25 (R-2026-09-25-115).* Until then this box read: "No backup of
    this project has ever been restored, so the backups are a setting that has been
    seen, not a restore that has been shown to work. Restore one, into a scratch
    project or as a PITR drill, and record what was observed: which backup, where it
    went, how long it took, and whether the restored `app.schema_migrations` and row
    counts matched. It gates the same moment as step 4b."

*Added 2026-12-27 (R-2026-09-30-230 HC): there is also a nightly encrypted copy of eight tables, kept
outside Supabase. It holds no sign-ins and no contacts. How to restore it, and what to do when one of its
keys is lost or leaks, is in `docs/runbook-backup.md`.*

**Restoring safely, as the drill established** (R-2026-09-25-115):
- **Never restore in place.** The latest daily backup can predate the latest
  migration and the latest accounts. It did on 2026-09-25: it held no operator. Restore
  to a new project and compare there.
- **A clone runs `pg_cron` as soon as it is restored.** That is safe here: OpenBed's only
  jobs are 017's `openbed_regenerate_snapshot` and `openbed_refresh_lga_rollup`, both
  inside the database, and no migration uses `pg_net`. A clone therefore makes no
  outbound call.
  *Restated 2026-09-27 (R-2026-09-26-136 DL-2 e; R-2026-09-27-137 DM-2): from 024's
  apply there are also 024's three retention jobs, `openbed_erase_lapsed_ward_logins`,
  `openbed_prune_ended_auth_sessions` and `openbed_check_withdrawn_facility_accounts`.
  They too run inside the database and make no outbound call, but in a clone the first
  two delete `auth` rows by age, so read a clone before 02:17 UTC or expect those rows
  gone.*
  *Restated 2026-12-27 (R-2026-09-30-228 HA): from 033's apply there is also
  `openbed_end_overdue_auth_sessions`, every five minutes. It too runs inside the database and
  makes no outbound call; in a clone it ends old sign-ins (it sets `not_after`) and deletes
  nothing.*
- **A clone holds a copy of the Auth identities, so delete it once it has been read.**

**Covered by tests: nothing** — same class as the region pin. Assertable via the
Management API, declined on credential-surface grounds, verified here instead.

A snapshot is moot for the FIRST apply, because the database is empty and there
is nothing to restore. It stops being moot the moment that apply succeeds.

---


## 4b. STOP — before the FIRST facility or ward-account row exists

**Nothing may create the first `app.facility` row or the first `app.ward_account`
row on THIS hosted project until every item below reads CLOSED** — whatever the
reason for creating it: a test, a staging trial, a signed agreement or no agreement
at all (R-2026-09-21-45).

**Restated 2026-09-24 (R-2026-09-24-75 BC-2), in the change that records 020's hosted
apply, each row read against the code at `4a6a9e9`.** Until then this section listed
the three defects below as open, and the invite gate as specified and not built. All
four are now closed in the code, and the evidence is on each row. **One item is still
open, the backup restore, so the gate has NOT cleared.** The gate itself is unchanged.

**THE GATE IS CLEAR, since 2026-09-25** (R-2026-09-25-115 CQ-2). Row 5 closed when a
backup was restored and read (step 4, box 3), so **all five rows read CLOSED.** What
still stands between hosted and facility one is not this gate. It is the email
provider's processor agreement (R-2026-09-25-108 CJ-2), which is the one remaining
hosted gate. It is also every open item in the decision record whose trigger is
"before facility one" (R-2026-09-25-116 CR-1). Both are listed at section 12.4 step 1.

*Restated 2026-09-30 (R-2026-09-30-174 EX-3).* The processor agreement (CJ-2) is CLOSED:
its box at 12.4 step 1 is ticked. What still stands between hosted and facility one is
every other open item there whose trigger is "before facility one".

**The trigger counts WARD accounts, not the operator's row** (R-2026-09-25-115 CQ-2).
Until 2026-09-25 this section said "the first `app.ward_account` row", and its check
expected `0|0`. But the operator's own row is an `app.ward_account` row
(`role = 'PLATFORM_ADMIN'`). It was created at H6 step 5 (`4459e348-098a-4e2f-89e4-fec261c1e58e`,
2026-09-25 07:55:58 UTC), before the gate cleared, **as intended**: R-2026-09-24-97 BY-1
ordered the operator bootstrap into H6, and only facility and ward logins waited on
-45. The old wording would have read that as the gate passing. **So the trigger is the
first `app.facility` row, or the first ward account: an `app.ward_account` row whose
`role <> 'PLATFORM_ADMIN'`.** This section's opening sentence and the heading keep
their old wording, as the record of what they said, and this paragraph restates them.

**The trigger is the ROW, not the occasion.** Onboarding can be staged, and an
account created "just to try it" makes every open item live before anyone intends
it. **An open item is unreachable only while those two tables are empty, and that is
the whole of its safety.** Read on this project **2026-09-21 16:58 UTC:
`app.facility` 0, `app.ward_account` 0.**

**Read again on 2026-09-25**, at the restore drill (R-2026-09-25-115; the live half of
step 4 box 3's query): `app.facility` **0**; `app.ward_account` **1**, the operator.
Ward accounts other than the operator: **0**. That last figure is **derived**, not
read on its own. The one row is the operator's, since H6 step 5's count of active
PLATFORM_ADMIN rows read 1. The restated check below has not yet been run on hosted.

| # | Item | Why it matters | Status, with the evidence |
|---|---|---|---|
| 1 | `'(unknown facility)'` rendered beside a **real** bed count when a ward references a facility absent from the payload | a count with no callable identity, rendered as if actionable — it tells someone routing an ambulance that beds exist somewhere they cannot ring | **CLOSED** (R-2026-09-23-66). The ward is dropped, not explained: `callableIdentity()` at `apps/public-dashboard/src/main.ts:221-228` decides, and returns null without a name and a number to call. Held by `tests/compliance/dashboard_identity_and_call.test.ts` ("a count renders only beside a callable facility"). 019 makes the case unreachable at source (`tests/db/snapshot_single_read.test.ts`) |
| 2 | `wardRowFrom` **defaulted** a clinical claim (`offering ?? 'NOT_OFFERED'`) and a concurrency token (`version ?? 0`, which became `p_expected_version`) | it asserted to a ward something the server never said, and turned optimistic concurrency into a guess | **CLOSED**. `wardRowFrom` at `apps/ward-console/src/main.ts:219-245` refuses the row instead: `offering` must be OFFERED or NOT_OFFERED (line 225), `version` a positive integer (line 227), and so on for every field. Held by `tests/compliance/ward_console_render.test.ts` ("B2 — a malformed ward row is refused, never defaulted") |
| 3 | the publish screen echoed **raw server text** to a ward user on an unrecognised status (R-2026-09-20-30 D1) | a clinical user mid-emergency should not be reading a database error, and server text can carry internals | **CLOSED**. `wardMessageFor` at `apps/ward-console/src/main.ts:167-180` maps a refusal to a fixed sentence, or to `UNRECOGNISED`, and only logs the body. Held by `tests/compliance/ward_console_render.test.ts` ("D1 — no raw server text reaches the screen") |
| 4 | the invite gate: no invite for a facility without a contact and a recorded agreement | a login handed to a facility that never accepted the agreement | **CLOSED by PR A** (3.4b-app; R-2026-09-24-88 BP-6, R-2026-09-24-90 BR-1). The gate is `app.provision_begin`, and since PR A the one path that creates a login goes through it: `scripts/provision_ward_account.mjs` calls `app.provision_begin` first and `app.provision_complete` last, writes no `app.*` table itself, and makes no Auth call on a refusal. The refusals are at `database/migrations/022_one_operator_and_reactivation.sql:121`, `:124` and `:127` (`NO_FACILITY_CONTACT`, `AGREEMENT_NOT_RECORDED`, `AGREEMENT_WITHDRAWN`), on hosted since 022's apply on 2026-09-25 (R-2026-09-25-105). *Restated 2026-09-25 (R-2026-09-25-105).* Until then this read "on hosted, until 022 is applied, the same three are 021's", at `database/migrations/021_facility_agreement_and_contact_write.sql:341`, `:344` and `:347`. Held by `tests/db/provision_script.test.ts` ("the script refuses at app.provision_begin, and makes ZERO Auth requests", counted at a stub GoTrue), `tests/compliance/provision_ward_account.test.ts` ("the gates have one implementation, in SQL"), and `tests/db/provisioning_gates.test.ts` for the functions themselves. *Restated 2026-09-24 (R-2026-09-24-88).* Until PR A this row read CLOSED on the SQL alone, and cited `021:313-322`, which is the role parse: the script called `generate_link` first and inserted the invite and the account itself, so no gate ran on the path that creates logins (the 3.4b-app kickoff's finding). |
| 5 | **a backup has never been restored** (R-2026-09-24-74 BB-4) | the backups are a setting that has been seen, not a restore that has been shown to work | **CLOSED on 2026-09-25** (R-2026-09-25-115). The 25 Sep 06:54:11 UTC physical backup was restored to a new project, and it read equal to live as at that moment. The operator, created after the backup, was correctly absent (step 4, box 3). The clone was deleted. A named human step; no script checks it. *Restated 2026-09-25.* Until then this cell read "**OPEN.** The checkbox is in step 4. A named human step; no script checks it" |


**HOW TO CHECK THE CONDITION, rather than remembering it.** Connect as step P
says, then:

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -tAc "select (select count(*) from app.facility) as facility, (select count(*) from app.ward_account where role <> 'PLATFORM_ADMIN') as ward_account"
```

**Reading it, since every row above is CLOSED** (R-2026-09-25-116 CR-2):
- **Before facility one, it reads `0|0`.** Record it at 12.4 step 1.
- **After that, it records the counts, and a non-zero reading stops nothing,** because
  no item above is open to become live. Facility two reads `1|…` at its own step 1,
  which is correct, and it goes on.

*Restated 2026-09-25 (R-2026-09-25-116 CR-2).* Until then this read "**Stop condition:**
`0|0`. **Anything else means the gate has already passed and every item above still
OPEN is LIVE**, not pending — report that rather than continuing." With every row
CLOSED, that would STOP facility two on a correct reading.

The second count is **ward accounts only**, so the operator's row is not
counted. `role` is `app.app_role NOT NULL`
(`database/migrations/003_app_facility_and_identity_tables.sql`), so `<>` cannot drop a
row with a NULL role. *Restated 2026-09-25 (R-2026-09-25-115 CQ-2).* Until then the
second count was `(select count(*) from app.ward_account)`, which reads `1` once the
operator exists.

**BOTH READINGS OF THIS CHECK ARE DEMONSTRATED** (method note 23 — a probe nobody
has seen fail is not evidence). Pasted into `zsh -f -i`, 2026-09-21:

- **against this hosted project: `0|0`** — the passing reading;
- **against a local development database: `8|0`** — the failing reading, because
  `database/seed/001_synthetic_seed.sql` inserts synthetic facilities on every
  `npm run db:reset`.

**The restated query, on a fresh local database, 2026-09-25**, in one transaction that
was rolled back:

| state | old query | restated query |
|---|---|---|
| the seed alone | `8\|0` | `8\|0` |
| plus an operator (`PLATFORM_ADMIN`) row | `8\|1` | `8\|0` |
| plus a `WARD_STAFF` row | `8\|2` | `8\|1` |

The restated count ignores the operator and catches a ward account. **It has not been
run on hosted.** The 2026-09-25 hosted figures above come from the drill's query.

**That second reading is also why this stays a human step rather than becoming a
script that refuses.** A guard keyed on "a facility row exists" fires on every
local reset and is removed by the next person who hits it. Any mechanical version
must test the HOST first — see R-2026-09-21-45.

> **THIS IS A NAMED HUMAN STEP. Nothing enforces it.** No script reads the list
> above and none is cited here, because none exists (Clause 4). A mechanical
> guard is proposed and deliberately not built — see R-2026-09-21-45.
> `scripts/provision_ward_account.mjs`, the only sanctioned way to create a ward
> account, has had a **host check** since PR 3.4b-app A (`scripts/provision_target.mjs`):
> the Auth URL and the database URL must name the same project, and a non-local run
> must name it with `--project-ref`. **It is not this guard.** It says where a run
> writes, never whether this step is clear. *Restated 2026-09-24 (R-2026-09-24-88
> BP-6 5): until then this block said the script had no host check at all.* Its header
> carries this same block.

**Why this section sits beside the backups one.** Section 4 exists because some
things must be true *before any real data exists*, and after that it is too late.
This is the same shape: after the first row, whatever is still open stops being
theoretical.

---


## 5. Apply migrations  *(was §3)*

**Two blocks, run separately, because the dry run is a stop condition and the
apply must not follow it until you have read the count.** Until 2026-09-14 both
commands sat in one block, so pasting it ran the apply straight after the dry run
and the stop condition could not be honoured by anyone who pasted the block.

Each block's first line waits silently for the connection string: paste it and
press Enter. Use `read -rs`, not an inline `export DATABASE_URL='...'` -- the
connection string carries the hosted database password and an inline export
writes it into your shell history. **Each block's last line removes it from the
shell again.**

The dry run. **Stop condition: the `WOULD APPLY` lines name exactly the migration
files this project has not yet received -- no more, no fewer.**

**Step P's PATH line is carried in below**, because `scripts/run_migrations.sh` calls `psql`.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/run_migrations.sh --dry-run
unset DATABASE_URL
```

**An error naming a database with a leading or trailing space -- `psql: database
"postgres " does not exist` -- is a stray character in the pasted connection
string, not a missing database.** `read -rs` hides what you paste, by design, so a
trailing space is invisible and will recur. Re-paste the string; do not
investigate the project. Observed on hosted 2026-09-17, on the first dry run of
017's apply (R-2026-09-17-01).

**What held on that run is the reason this is recorded, not the typo.**
`scripts/run_migrations.sh` refused to report ANY migration count over the failed
connection: it printed psql's error and "NO MIGRATION COUNT IS REPORTED", and
exited 3. A count over a dead connection is indistinguishable from one taken
against a virgin database, and that count is this step's stop condition. That is
`.claude/rules/test-conventions.md`'s "a check that could not run must never report
a verdict" firing on a real hosted apply -- the first time, per R-2026-09-17-01.
On 2026-09-12 the refusal was added (commit 4b75f43), after the same script had
printed `13 migration(s) pending.` against a host that did not resolve.

**The dry run is a stop condition, not a look.** A dry run without a stated
expectation is just output. The expectation is stated as **files, not a count**:
a count moves every time a migration is added, and a stop condition that reads
wrong on a correct run teaches whoever runs it to ignore stop conditions.
Restated 2026-09-14: until then this read `exactly 13 migration(s) pending.`, and
migration 014 made that wrong.

- **The hosted project today** holds 001 through 033 (see step 7), and the
  repository ends at 033. Every file up to and including
  `033_session_limits.sql` must read `already applied`;
  there must be no `WOULD APPLY` line; and the dry
  run must end
  `0 migration(s) pending.` A migration added after this one is applied by the fences below, in the order step 5 gives them.
- **Restated 2026-12-29 (R-2026-09-30-233 HF), in the change that records 033's
  hosted apply.** Until then this expected 001 through 032, exactly one `WOULD APPLY`
  line naming `033_session_limits.sql`, and `1 migration(s) pending.`, which was right from
  #143's merge until the apply.
- **Restated 2026-12-27 (R-2026-09-30-228 HA), in the change that ADDS 033.** Until then
  this expected no `WOULD APPLY` line and `0 migration(s) pending.`, which was right
  from 032's hosted apply while the repository also ended at 032.
- **Restated 2026-12-27 (R-2026-09-30-225 GX), in the change that records 032's
  hosted apply.** Until then this expected 001 through 031, exactly one `WOULD APPLY`
  line naming `032_backup_role.sql`, and `1 migration(s) pending.` The founder's dry run
  printed exactly that on 2026-12-27, and the apply that followed took the ledger to 32.
- **Restated 2026-12-27 (R-2026-09-30-223 GV), in the change that ADDS 032.** Until then
  this expected no `WOULD APPLY` line and `0 migration(s) pending.`, which was right
  from 031's hosted apply while the repository also ended at 031.
- **Restated 2026-10-08 (R-2026-09-30-215 GN), in the change that records 031's
  hosted apply.** Until then this expected 001 through 030, exactly one `WOULD APPLY`
  line naming `031_facility_address.sql`, and `1 migration(s) pending.` The
  founder's dry run printed exactly that on 2026-10-08 (its tail was pasted), and the
  apply that followed took the ledger to 31.
- **Restated 2026-10-08 (R-2026-09-30-214 GN), in the change that ADDS 031.** Until then
  this expected no `WOULD APPLY` line and `0 migration(s) pending.`, which was right
  from 030's hosted apply while the repository also ended at 030.
- **Restated 2026-10-07 (R-2026-09-30-208 GH), in the change that records 030's
  hosted apply.** Until then this expected 001 through 029, exactly one `WOULD APPLY`
  line naming `030_truncate_guard_audit_tables.sql`, and `1 migration(s) pending.` The
  founder's dry run printed exactly that on 2026-10-07 (its tail was pasted), and the
  apply that followed took the ledger to 30.
- **Restated 2026-10-07 (R-2026-09-30-205 GE), in the change that ADDS 030.** Until then
  this expected no `WOULD APPLY` line and `0 migration(s) pending.`, which was right
  from 029's hosted apply while the repository also ended at 029.
- **Restated 2026-10-06 (R-2026-09-30-203 GC), in the change that records 029's
  hosted apply.** Until then this expected 001 through 028, exactly one `WOULD APPLY`
  line naming `029_facility_reporting_approval.sql`, and `1 migration(s) pending.` The
  founder's dry run printed exactly that on 2026-10-06, and the apply that followed took
  the ledger to 29.
- **Restated 2026-10-06 (R-2026-09-30-201 GA), in the change that ADDS 029.** Until then
  this expected no `WOULD APPLY` line and `0 migration(s) pending.`, which was right
  from 028's hosted apply while the repository also ended at 028.
- **Restated 2026-10-01 (R-2026-09-30-177 FA-5 b), in the change that records 028's
  hosted apply.** Until then this expected 001 through 027, exactly one `WOULD APPLY`
  line naming `028_operator_scheduler_status.sql`, and `1 migration(s) pending.` The
  founder's dry run printed exactly that on 2026-09-30, and the apply that followed took
  the ledger to 28.
- **Restated 2026-09-30 (R-2026-09-30-175 EY-1, EY-2), in the change that records 027's
  hosted apply and ADDS 028.** Until then this expected 001 through 026, exactly one
  `WOULD APPLY` line naming `027_scheduler_status.sql`, and `1 migration(s) pending.`
  The founder's second dry run printed twenty-seven `already applied` lines and no
  `WOULD APPLY` line on 2026-09-30, after 027's apply.
- **Restated 2026-09-30 (R-2026-09-29-173 EW-1), in the change that ADDS 027.**
  Until then this expected no `WOULD APPLY` line and `0 migration(s) pending.`, which
  was right from 025's and 026's hosted apply while the repository also ended at 026.
- **Restated 2026-09-28 (R-2026-09-28-149 DY-1), in the change that records 025's and
  026's hosted apply.** Until then this expected 001 through 024, exactly two
  `WOULD APPLY` lines naming `025_facility_reporter_role.sql` and then
  `026_facility_reporter_and_checks.sql`, and `2 migration(s) pending.` The founder's
  dry run printed exactly that on 2026-09-28, and the apply that followed took the
  ledger to 26.
- **Restated 2026-09-27 (R-2026-09-27-144 DT l), in the change that ADDS 025 and 026.**
  Until then this expected no `WOULD APPLY` line and `0 migration(s) pending.`, which
  was right from 024's hosted apply while the repository ended at 024.
- **Restated 2026-09-27 (R-2026-09-27-139 DO-1 a), in the change that records 024's
  hosted apply.** Until then this expected 001 through 023, exactly one `WOULD APPLY`
  line naming `024_retention_jobs.sql`, and `1 migration(s) pending.` The founder's
  dry run printed exactly that on 2026-09-27, and the apply that followed took the
  ledger to 24.
- **Restated 2026-09-27 (R-2026-09-26-136 DL-2), in the change that ADDS 024.**
  Until then this expected no `WOULD APPLY` line and `0 migration(s) pending.`,
  which was right from 023's hosted apply while the repository ended at 023.
- **Restated 2026-09-25 (R-2026-09-25-105), in the change that records 022's and 023's
  hosted apply.** Until then this expected 001 through 021, exactly two `WOULD APPLY`
  lines naming `022_one_operator_and_reactivation.sql` and then
  `023_operator_register_location_and_phone.sql`, and `2 migration(s) pending.` The
  founder's dry run printed exactly that on 2026-09-25, and the one run that followed
  applied both and took the ledger to 23 (R-2026-09-25-103: the runner applies every
  pending file, so 022 and 023 were applied together).
- **Restated 2026-09-24 (R-2026-09-24-98 BZ-2 c), in the change that ADDS 023.**
  Read, not assumed: `database/migrations/applied-hosted.json` records 21, and no
  entry in the record says 022 has been applied on hosted, so both are pending. Until
  then this expected exactly one `WOULD APPLY` line, naming 022, and
  `1 migration(s) pending.`, which was right from 022's merge while the repository
  ended at 022. If 022's apply is recorded before 023's, this bullet is restated in
  that change to name 023 alone.
- **Restated 2026-09-24 (R-2026-09-24-90 BR-1 d), in the change that ADDS 022.**
  Until then this expected no `WOULD APPLY` line and `0 migration(s) pending.`,
  which was right from 021's hosted apply while the repository ended at 021.
- **Restated 2026-09-24 (R-2026-09-24-85), in the change that records 021's hosted
  apply.** Until then this expected 001 through 020, exactly one `WOULD APPLY` line
  naming `021_facility_agreement_and_contact_write.sql`, and `1 migration(s) pending.`
  The founder's dry run printed exactly that on 2026-09-24, and the apply that
  followed took the ledger to 21.
- **Restated 2026-09-24 (R-2026-09-24-78), in the change that ADDS 021.** Until
  then this expected no `WOULD APPLY` line and `0 migration(s) pending.`, which was
  right from 020's hosted apply while the repository ended at 020.
- **Restated 2026-09-24 (R-2026-09-24-77), in the change that records 020's hosted
  apply.** Until then this expected 001 through 019, exactly one `WOULD APPLY` line
  naming `020_operator_functions_and_listing.sql`, and `1 migration(s) pending.` The
  founder's dry run printed exactly that on 2026-09-24, and the apply that followed
  took the ledger to 20.
- **Restated 2026-09-23 (R-2026-09-23-71), in the change that ADDS 020.** Until
  then this expected no `WOULD APPLY` line and `0 migration(s) pending.`, which was
  right while the repository and hosted both ended at 019.
- **Restated 2026-09-23 (R-2026-09-23-69), in the change that records 019's hosted
  apply.** Until then this expected 001 through 018, exactly one `WOULD APPLY` line
  naming `019_snapshot_single_read_and_mirror_integrity.sql`, and
  `1 migration(s) pending.` The founder's dry run printed exactly that on
  2026-09-23, and the apply that followed took the ledger to 19.
- **Restated 2026-09-23 (R-2026-09-23-66), in the change that ADDS 019** -- the
  change the rule at the top of this list asks for. Until then this expected no
  `WOULD APPLY` line and `0 migration(s) pending.`, which was right while the
  repository and hosted both ended at 018.
- **Restated 2026-09-22 (R-2026-09-22-52), in the change that records 018's hosted
  apply.** Until then this expected 001 through 017, exactly one `WOULD APPLY` line
  naming `018_close_mirror_read_and_push_surfaces.sql`, and `1 migration(s) pending.`
  The founder's dry run printed exactly that, and the apply that followed it at
  **2026-09-22 05:40:40 UTC** is where the accumulation boundary closed. This is the
  first restatement of this list made by the change the rule actually asks for --
  the one that records the apply -- rather than by a change catching up afterwards.
- **Restated 2026-09-21 (R-2026-09-21-50), in the change that PRECEDES 018's
  hosted apply — and it should have been restated in the change that ADDED 018.**
  Until then this expected no `WOULD APPLY` line and `0 migration(s) pending.`,
  which was right while the repository ended at 017. **#61 merged migration 018
  and left this list alone**, so between that merge and this change the document
  said a correct dry run must print nothing pending, while a correct dry run
  printed 018. That is the failure the last bullet of this list exists to
  prevent, and it happened anyway — which is why
  `tests/compliance/runbook_migration_expectation.test.ts` now derives this
  expectation from the migrations directory instead of trusting anyone to
  remember.
- **Restated 2026-09-17 (R-2026-09-17-01), in the change that records 017's
  apply.** Until then this expected exactly one `WOULD APPLY` line,
  `017_snapshot_schedule.sql`, and `1 migration(s) pending.` The founder's run
  printed exactly that and applied it.
- **Restated 2026-09-16 (R-2026-09-16-09), in the change that adds 017.** Until
  then this expected no `WOULD APPLY` line and `0 migration(s) pending.`, which was
  right for a project at 016 while the repository also ended at 016.
- **Restated 2026-09-16 (R-2026-09-16-02).** Until that day this expected three
  `WOULD APPLY` lines -- `014_publish_ward_status.sql`,
  `015_ward_status_history_text_category.sql`, `016_snapshot.sql` -- and
  `3 migration(s) pending.` The founder's run printed exactly those three, in
  that order, and applied them. Left as it was, the expectation would now read
  wrong on a correct run, which is the failure this section is about.
- **Any `WOULD APPLY` line AT ALL, or any count other than
  `0 migration(s) pending.`: stop and report.** Another file pending means
  either a migration reached the repository after the list was last restated, or
  hosted is not where this document says it is.
  - *Restated 2026-12-29 (R-2026-09-30-233 HF), in the change that records 033's
    hosted apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than the one
    named above, or any count other than `1 migration(s) pending.`", which was right from
    #143's merge until the apply.*
  - *Restated 2026-12-27 (R-2026-09-30-228 HA), in the change that adds 033. Until then
    this bullet read "Any `WOULD APPLY` line AT ALL, or any count other than
    `0 migration(s) pending.`", which was right from 032's hosted apply until this
    change.*
  - *Restated 2026-12-27 (R-2026-09-30-225 GX), in the change that records 032's
    hosted apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than the one
    named above, or any count other than `1 migration(s) pending.`", which was right from
    #140's merge until the apply.*
  - *Restated 2026-12-27 (R-2026-09-30-223 GV), in the change that adds 032. Until then
    this bullet read "Any `WOULD APPLY` line AT ALL, or any count other than
    `0 migration(s) pending.`", which was right from 031's hosted apply until this
    change.*
  - *Restated 2026-10-08 (R-2026-09-30-215 GN), in the change that records 031's
    hosted apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than the one
    named above, or any count other than `1 migration(s) pending.`", which was right from
    #131's merge until the apply.*
  - *Restated 2026-10-08 (R-2026-09-30-214 GN), in the change that adds 031. Until then
    this bullet read "Any `WOULD APPLY` line AT ALL, or any count other than
    `0 migration(s) pending.`", which was right from 030's hosted apply until this
    change.*
  - *Restated 2026-10-07 (R-2026-09-30-208 GH), in the change that records 030's
    hosted apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than the one
    named above, or any count other than `1 migration(s) pending.`", which was right from
    #124's merge until the apply.*
  - *Restated 2026-10-07 (R-2026-09-30-205 GE), in the change that adds 030. Until then
    this bullet read "Any `WOULD APPLY` line AT ALL, or any count other than
    `0 migration(s) pending.`", which was right from 029's hosted apply until this
    change.*
  - *Restated 2026-10-06 (R-2026-09-30-203 GC), in the change that records 029's
    hosted apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than the one
    named above, or any count other than `1 migration(s) pending.`", which was right from
    #122's merge until the apply.*
  - *Restated 2026-10-06 (R-2026-09-30-201 GA), in the change that adds 029.
    Until then this bullet read "Any `WOULD APPLY` line AT ALL, or any count other than
    `0 migration(s) pending.`", which was right from 028's hosted apply until this
    change merged.*
  - *Restated 2026-10-01 (R-2026-09-30-177 FA-5 b), in the change that records 028's
    hosted apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than the one
    named above, or any count other than `1 migration(s) pending.`", which was right from
    #108's merge until the apply.*
  - *Restated 2026-09-30 (R-2026-09-29-173 EW-1), in the change that adds 027.
    Until then this bullet read "Any `WOULD APPLY` line AT ALL, or any count other than
    `0 migration(s) pending.`", which was right from 025's and 026's hosted apply until
    this change merged.*
  - *Restated 2026-09-28 (R-2026-09-28-149 DY-1), in the change that records 025's and
    026's hosted apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than
    the two named above, or any count other than `2 migration(s) pending.`", which was
    right from #93's merge until the apply.*
  - *Restated 2026-09-27 (R-2026-09-27-144 DT l), in the change that adds 025 and 026.
    Until then this bullet read "Any `WOULD APPLY` line AT ALL, or any count other than
    `0 migration(s) pending.`", which was right from 024's hosted apply until this
    change merged.*
  - *Restated 2026-09-27 (R-2026-09-27-139 DO-1 a), in the change that records 024's
    hosted apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than the
    one named above, or any count other than `1 migration(s) pending.`", which was
    right from 024's merge until the apply.*
  - *Restated 2026-09-27 (R-2026-09-26-136 DL-2), in the change that adds 024. Until
    then this bullet read "Any `WOULD APPLY` line AT ALL, or any count other than
    `0 migration(s) pending.`", which was right from 023's hosted apply until 024's
    merge.*
  - *Restated 2026-09-25 (R-2026-09-25-105), in the change that records 022's and
    023's hosted apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than
    the two named above, or any count other than `2 migration(s) pending.`", which was
    right from 023's merge until the apply.*
  - *Restated 2026-09-24 (R-2026-09-24-98 BZ-2 c), in the change that adds 023. Until
    then this bullet read "Any `WOULD APPLY` line OTHER than the one named above, or
    any count other than `1 migration(s) pending.`", which was right from 022's merge
    while the repository ended at 022.*
  - *Restated 2026-09-24 (R-2026-09-24-90 BR-1 d), in the change that adds 022. Until
    then this bullet read "Any `WOULD APPLY` line AT ALL, or any count other than
    `0 migration(s) pending.`", which was right from 021's apply while the
    repository ended at 021.*
  - *Restated 2026-09-24 (R-2026-09-24-85), in the change that records 021's hosted
    apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than the one
    named above, or any count other than `1 migration(s) pending.`", which was right
    from 021's merge until the apply.*
  - *Restated 2026-09-24 (R-2026-09-24-78), in the change that adds 021. Until then
    this bullet read "Any `WOULD APPLY` line AT ALL, or any count other than
    `0 migration(s) pending.`", which was right from 020's apply while the
    repository ended at 020.*
  - *Restated 2026-09-24 (R-2026-09-24-77), in the change that records 020's hosted
    apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than the one
    named above, or any count other than `1 migration(s) pending.`", which was right
    from 020's merge until the apply.*
  - *Restated 2026-09-23 (R-2026-09-23-71), in the change that adds 020. Until then
    this bullet read "Any `WOULD APPLY` line AT ALL, or any count other than
    `0 migration(s) pending.`", which was right while the repository ended at 019.*
  - *Restated 2026-09-23 (R-2026-09-23-69), in the change that records 019's hosted
    apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than the one
    named above, or any count other than `1 migration(s) pending.`", which was right
    from 019's merge until the apply.*
  - *Restated 2026-09-23 (R-2026-09-23-66), in the change that adds 019. Until then
    this bullet read "Any `WOULD APPLY` line AT ALL, or any count other than
    `0 migration(s) pending.`", which was right while the repository ended at 018.*
  - *Restated 2026-09-22 (R-2026-09-22-52), in the change that records 018's hosted
    apply. Until then this bullet read "Any `WOULD APPLY` line OTHER than the one
    named above, or any count other than `1 migration(s) pending.`", which was right
    from #62's merge until the apply. The count is spelled out here rather than
    deferred to "the one stated" so this bullet reads alone, and so
    `tests/compliance/runbook_migration_expectation.test.ts` can parse it.*
  - *Restated 2026-09-21 (R-2026-09-21-51). Until then this bullet read "Any
    `WOULD APPLY` line at all, or any count other than zero", which was right while
    the repository ended at 017 and **contradicted the first bullet of this list
    from the moment 018 was named there.** It was missed by the change that
    restated the rest of the list — the same defect, in the change written to fix
    it. The count is spelled out here rather than deferred to "the one stated" so
    this bullet reads alone, and so
    `tests/compliance/runbook_migration_expectation.test.ts` can parse it and
    assert all three statements of the expectation agree.*
- **When a migration is added,** this list is restated in the same change that
  adds it, never in a follow-up: in between, the document would be wrong.

#### THE RESTATE RULE, AND IT GOVERNS MORE THAN THIS LIST (R-2026-09-21-50)

**Every section of either runbook that states an expected HOSTED state a migration
can change is restated in the change that ADDS the migration, never in a
follow-up.** Both runbooks: this one and `docs/runbook-cloudflare-pages-beds-json.md`.

The sections that carry it today are marked with a pointer back here:

| Section | What it expects that a migration can falsify |
|---|---|
| §5, the list above | which files are pending, and the pending count |
| §6 | whether the publishable key can read the three mirrors |
| §10 | which tables are in `supabase_realtime` |
| §7 | which migrations hosted holds |

**Why it is being widened now.** The rule above already existed and was scoped to
"this list". §6 and §10 had no such rule — and migration 018, merged in #61,
falsified both of them while §5 was the only section anyone thought to check.
**A rule that covers one instance of a class teaches everyone that the rest of the
class is fine.**

**NOT ASSERTED BY ANY SCRIPT, and it cannot be** (Clause 4 route 2 — a named human
step, no cited artefact). §6's and §10's expectations are readings taken against the
hosted project; nothing inside this repository can derive them, and a test claiming
to check them would be the phantom enforcement Clause 4 forbids. §5's expectation
IS derivable, and is now derived —
`tests/compliance/runbook_migration_expectation.test.ts`. **One of the four is
mechanical and three are human. Do not read the guard as covering the table.**

**The mechanical half that does reach all four** is the pull-request template:
`.github/PULL_REQUEST_TEMPLATE.md` asks every change touching
`database/migrations/` which runbook expectations it changes, and "none" has to
carry a reason. A template cannot force an answer; it puts the question where it
will be read.

### Before applying 017: pg_cron must be available to the database

**Why (R-2026-09-16-07).** `017_snapshot_schedule.sql` runs `CREATE EXTENSION IF
NOT EXISTS pg_cron`. pg_cron only loads if it is in `shared_preload_libraries`,
and whether the hosted project offers it is a platform fact the repository cannot
assert. Locally it is preloaded, 1.6.4, not installed (observed 2026-09-16). If
hosted does not offer it, the apply fails inside 017's transaction and nothing of
017 commits -- safe, but the fix is founder-side and belongs before the apply.

This block only reads. The first line waits silently for the connection string;
the last removes it.

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -Atc "select name || ' default=' || default_version || ' installed=' || coalesce(installed_version, 'none') from pg_available_extensions where name = 'pg_cron'"
psql "$DATABASE_URL" -Atc "select 'preloaded=' || (current_setting('shared_preload_libraries') like '%pg_cron%')"
unset DATABASE_URL
```

- **PASS:** a `pg_cron default=... installed=...` line, and `preloaded=true`.
  `installed=none` is expected before the apply.
- **No `pg_cron` line, or `preloaded=false`: stop.** Enabling the extension is a
  dashboard action and is the founder's. Do not run the apply until this read
  passes.

- [x] pg_cron available on hosted before 017's apply, 2026-09-17: `pg_cron default=1.6.4 installed=none` and `preloaded=true`. Hosted pg_cron 1.6.4 matches the local 1.6.4 the Bundle 0 probes ran against.

Only after reading those lines, the apply:

**Step P's PATH line is carried in below**, because `scripts/run_migrations.sh` calls `psql`.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/run_migrations.sh
unset DATABASE_URL
```

### After the apply: PostgREST must be serving 015's signature, not a cached one

**Why this exists (ruling R-2026-09-15-02).** PostgREST caches the schema, and 015
drops `ward_status_history` and recreates it with a `text` parameter. Supabase's
DDL event trigger should make PostgREST reload, and "should" is how a
production-only failure gets written. So the reload is sent explicitly, then the
answer is probed. No session is needed, which is the point: a ward session cannot
exist before onboarding (B1 in
the decision record, which is held outside this repository).

**The mechanism, observed 2026-09-15 on the local stack (PostgREST 16.2, Supabase
CLI 2.117.0) with the local anon key.** Both answers are HTTP 401 with code
`42501`; they differ in the object they name.
- **A fresh cache** resolves the `text` signature, calls the function, and the
  grant refuses anon: `permission denied for function ward_status_history`.
- **A stale cache** still holds 011's `app.ward_category` signature, casts to it,
  and fails on the schema: `permission denied for schema app`. Planted by applying
  015 with the DDL event triggers suppressed (`session_replication_role =
  replica`) after a reload in 011's state.

**The fresh-cache string is now observed hosted.** The founder ran this step's
blocks against `klrlpxysjsjpdkeqdhvl` on 2026-09-16, after the apply of 014-016,
with the key this step's own block obtains, and the probe answered PASS on
`permission denied for function ward_status_history`. **The stale-cache string
has still never been seen hosted** -- it was planted locally. Both
strings are vendor prose, which changes. That is why the probe below passes on
one exact string only. **An answer matching NEITHER string is a FAILURE, never a
pass**: a probe that passes once it stops understanding the answer is vacuous.

The reload. The first line waits silently for the connection string; the last
removes it.

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "notify pgrst, 'reload schema'"
unset DATABASE_URL
```

Wait a few seconds, then take the key exactly as step 6 does:

```bash
KEY="$(bash scripts/get_publishable_key.sh)" || KEY=
case "$KEY" in
  sb_publishable_?*) echo "key obtained" ;;
  *) echo "STOP: no usable publishable key. Do not run the probe -- its answer now means nothing."; KEY= ;;
esac
```

The probe. It prints a verdict, not the body:

```bash
BODY="$(curl -s --max-time 12 -X POST "https://klrlpxysjsjpdkeqdhvl.supabase.co/rest/v1/rpc/ward_status_history" -H "apikey: ${KEY:?no key -- refusing to probe}" -H "Content-Type: application/json" -d '{"p_category":"ICU_ADULT"}')" || BODY=
case "$BODY" in
  *'"permission denied for function ward_status_history"'*) echo "PASS: PostgREST resolved the text signature and the grant refused anon" ;;
  *'"permission denied for schema app"'*) echo "STOP: stale schema cache -- send the reload again, wait, and re-probe" ;;
  *) echo "FAIL: the answer matches neither observed message -- the probe no longer understands it" ;;
esac
unset KEY BODY
```

- **PASS:** tick the box below.
- **STOP:** run the reload block again, wait, and re-run the probe. A second STOP
  is reported, not retried a third time.
- **FAIL:** stop and report. Do not tick. Do not rewrite the expected string to
  match what came back without a new observation of both states.

- [x] Post-apply probe, 2026-09-16: **PASS**, matching the fresh-cache string `permission denied for function ward_status_history`
- [x] Post-apply probe after 017, 2026-09-17: reload NOTIFY sent, **PASS** on the same fresh-cache string

### After the apply: who owns the SECURITY DEFINER writers

**Why (R-2026-09-15-08, H2).** `app.project_facility` (008) and
`app.regenerate_snapshot()` (016) run as their OWNER, so the owner's role
attributes decide whether their reads and writes on the FORCE-RLS mirrors bypass
RLS. Hosted `postgres` holds `rolbypassrls t` (observed 2026-09-15). **The owner
was observed on 2026-09-16: both functions are owned by `postgres`,** the role
that applies the migrations, which closes H2 in full (R-2026-09-16-02). The read
below is kept as the check every future apply runs.

**From 017 on it reads THREE functions.** 017 gives `app.refresh_lga_rollup()`
(009) a scheduled caller and `row_security = off`, so its owner matters in the
same way: the job runs it as `postgres`, and an owner without BYPASSRLS would make
every refresh raise.

The first line waits silently for the connection string; the last removes it.

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -Atc "select proname || ' owner=' || pg_get_userbyid(proowner) from pg_proc where proname in ('project_facility', 'refresh_lga_rollup', 'regenerate_snapshot') order by proname"
unset DATABASE_URL
```

- **PASS:** exactly three lines, `project_facility owner=postgres`,
  `refresh_lga_rollup owner=postgres` and `regenerate_snapshot owner=postgres`.
  Record them with the date. Recorded 2026-09-16, before 017, with the two lines
  that query then read.
- **Any other owner, or fewer lines: stop and report.** Do not change ownership
  by hand; a different owner changes what `row_security = off` and the FORCE RLS
  tables mean for all three functions.

- [x] Owners read, 2026-09-16: `project_facility owner=postgres` and `regenerate_snapshot owner=postgres`
- [x] Owners read after 017, 2026-09-17, three lines: `project_facility owner=postgres`, `refresh_lga_rollup owner=postgres`, `regenerate_snapshot owner=postgres`

### After the apply: the reader policy is actually there

**Why this exists (R-2026-09-16-02).** 016 creates `public.snapshot_current`'s one
reader policy inside a `pg_policies`-guarded `DO` block, so psql echoes `DO`
whether the block created the policy or found one already there. **The apply's own
output cannot witness the policy.** Nor would an ordinary read notice its absence:
`service_role` holds `rolbypassrls t` on hosted, so it returns the rows either
way, and a missing policy would surface only at the platform change the policy
exists to survive -- the restore or upgrade that clears that attribute. So the
policy is read directly.

This block only reads. The first line waits silently for the connection string;
the last removes it.

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -Atc "select policyname || ' | ' || cmd || ' | permissive=' || permissive || ' | roles=' || roles::text || ' | qual=' || coalesce(qual,'(null)') || ' | with_check=' || coalesce(with_check,'(null)') from pg_policies where schemaname = 'public' and tablename = 'snapshot_current' order by policyname"
psql "$DATABASE_URL" -Atc "select relrowsecurity || ' ' || relforcerowsecurity from pg_class where oid = 'public.snapshot_current'::regclass"
unset DATABASE_URL
```

**PASS: exactly one policy row, and exactly these two lines.**

```
snapshot_current_service_role_select | SELECT | permissive=PERMISSIVE | roles={service_role} | qual=true | with_check=(null)
true true
```

**It is `true true`, not `t t`, and that is not a typo.** `relrowsecurity` and
`relforcerowsecurity` are `boolean`, and concatenating a boolean into text renders
`true` or `false`. `t` and `f` are only psql's column DISPLAY form, which `-Atc`
with `||` never produces. The first draft of this step's ruling expected `t t`;
the run printed `true true`. A stop condition that reads wrong on a correct run
teaches whoever runs it to ignore stop conditions -- the same reason this step
expresses the dry run as files rather than as a count.

**Stop and report on anything else:** zero rows, more than one policy, or any
difference in the name, the command, the role, the qualifier or the check.
**Never create or alter the policy by hand.** Hosted would then carry a policy no
migration produced, out of step with `database/migrations/016_snapshot.sql` and
with `tests/db/snapshot.test.ts`, which asserts this exact shape on every run.

- [x] Reader policy read, 2026-09-16: one row, `snapshot_current_service_role_select | SELECT | permissive=PERMISSIVE | roles={service_role} | qual=true | with_check=(null)`, and `true true`
- [x] Reader policy read after 017, 2026-09-17: unchanged and exact -- the same one row and `true true`

### After the apply of 017: the two jobs are scheduled, active, and running

**Why (R-2026-09-16-10).** The repository cannot prove the hosted jobs are live.
`tests/db/snapshot_schedule_state.test.ts` asserts what 017 PRODUCES, from a
rolled-back re-application, and the db test run deliberately pauses both jobs so
they cannot write mid-test. A green suite is therefore not a live-schedule
guarantee. This step is where "active on hosted" is observed. **On hosted the jobs
must NOT be paused**; nothing here pauses them.

This block only reads. The first line waits silently for the connection string;
the last removes it.

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -Atc "select jobname || ' | ' || schedule || ' | ' || command || ' | ' || username || ' | active=' || active from cron.job where jobname like 'openbed_%' order by jobname"
psql "$DATABASE_URL" -Atc "select proname || ' ' || array_to_string(proconfig, ',') from pg_proc where proname = 'refresh_lga_rollup'"
unset DATABASE_URL
```

**PASS: exactly these three lines.**

```
openbed_refresh_lga_rollup | */5 * * * * | select app.refresh_lga_rollup() | postgres | active=true
openbed_regenerate_snapshot | * * * * * | select app.regenerate_snapshot() | postgres | active=true
refresh_lga_rollup search_path="",row_security=off
```

*Restated 2026-09-27 (R-2026-09-26-136 DL-2 e): from 024's apply the first query also
lists 024's three jobs, `openbed_erase_lapsed_ward_logins`,
`openbed_prune_ended_auth_sessions` and `openbed_check_withdrawn_facility_accounts`
(the third by R-2026-09-27-137 DM-2), so a correct project then reads six lines here,
not three. 024's jobs are read in "024's apply", fence B.*
*Restated 2026-12-27 (R-2026-09-30-228 HA): from 033's apply it also lists
`openbed_end_overdue_auth_sessions`, so a correct project then reads seven lines here. That
job is read in "033's apply", step 8.*

Then **wait at least five minutes**, so both jobs have had a tick, and read the
runs. This block only reads.

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -Atc "select j.jobname || ' ' || d.status || ' ' || count(*) from cron.job_run_details d join cron.job j using (jobid) where j.jobname like 'openbed_%' group by j.jobname, d.status order by 1"
unset DATABASE_URL
```

- **PASS:** a `succeeded` line for BOTH jobs, and no `failed` line. Each line is
  the job, the status and a run count, e.g. `openbed_regenerate_snapshot succeeded 5`.
- **A `failed` line for `openbed_refresh_lga_rollup` alone, once, beside
  `succeeded` lines,** can be a lost race with another refresh: two overlapping
  refreshes make the second fail on the primary key and leave correct rows (observed
  locally 2026-09-16, and recorded in 017's header). Read again after the next
  tick; a second `failed` is stopped and reported.
- **Anything else -- a missing job, `active=false`, another role, a different
  schedule or command, no `succeeded` line: stop and report.** Do not reschedule
  or alter a job by hand; hosted would then run a schedule no migration produced.

- [x] 017's jobs read on hosted, 2026-09-17: `openbed_refresh_lga_rollup | */5 * * * * | select app.refresh_lga_rollup() | postgres | active=true`, `openbed_regenerate_snapshot | * * * * * | select app.regenerate_snapshot() | postgres | active=true`, `refresh_lga_rollup search_path="",row_security=off`; runs `openbed_refresh_lga_rollup succeeded 3` and `openbed_regenerate_snapshot succeeded 13`, no `failed` line (consistent with five-minute and one-minute cadences over about thirteen minutes)

### After the apply: record the frozen boundary in the repository

**Why (R-2026-09-16-03).** A migration recorded in hosted's `app.schema_migrations`
has already run there, and editing the file afterwards makes this repository
disagree with the database **silently** -- the ledger still holds the filename and
the schema still holds the old shape. The rule is therefore a criterion, not a
range: **frozen once ledgered.** `database/migrations/applied-hosted.json` is the
one place the range lives, and `tests/compliance/frozen_migrations.test.ts` reds
when a frozen file's bytes change.

**That file cannot see hosted, so this step is what keeps it true.** Run it with
the ledger count read in the block above -- not with a number from memory. The
recorder refuses if that count and the repository's forward migrations disagree.

### 018's apply CLOSED the boundary — 2026-09-22 05:40:40 UTC

**DISCHARGED, founder-side (method note 13; R-2026-09-19-24 B5), recorded by
R-2026-09-22-52.** Hosted holds 001-018. Migration 018 removed the three public
mirrors from the `supabase_realtime` publication and revoked `SELECT` on them from
`anon` and `authenticated` — the founder's decision of 2026-09-19, answering
R-2026-09-17-09 D.

**THE ACCUMULATION BOUNDARY CLOSED ON HOSTED AT 2026-09-22 05:40:40 UTC**, the
timestamp of the apply run itself, read `date -u` in the same session. Block B was
taken minutes before it and block E minutes after it, on the same project; both
readings are below, and each is the other's failing half.

**From that moment the history-is-private commitment is available to a facility
agreement** — subject to one condition and no others: the use rule on
`018_close_mirror_read_and_push_surfaces.down.sql`, immediately below. While that
reversal is applied to the hosted project the commitment is false, and no agreement
may carry it.

*Restated 2026-09-22 (R-2026-09-22-52), in the change that records the apply.* Until
then this block read *"Hosted holds 001-017; 018 is merged and NOT applied"* and
*"until this apply is recorded, the history-is-private commitment is NOT available,
whatever any pull request's state"*. **The distinction it was written to hold did
hold**: a merged migration changes this repository and not the database a facility's
data sits in, and the commitment opened on the apply rather than on #61's merge.

#### B. BEFORE THE APPLY — take the reading 018 is about to change

**This is the failing half of everything in the post-apply block, and it is only
available now.** Method note 23: a probe nobody has seen give the other answer is
not evidence. After the apply, §6 expects a refusal and §10 expects an empty
publication; run both NOW, while the correct answer is still the opposite one, and
paste the output. The same two probes, opposite verdicts, minutes apart, on one
project.

**Do not skip this because the answer is already known.** Knowing it is not the
same as having recorded it, and after the apply it cannot be taken again.

**This block takes the key itself.** It is the same guard step 6 uses, and it is
here rather than pointed at, because this document's own rule is that *each block
that needs a credential reads it itself rather than inheriting it from an earlier
step*. The `case` arm is what makes the refusals below mean something: a script
that fails inside `$( )` leaves `KEY` empty and the shell carries on, and every
probe then returns 401 — which reads as "the boundary held".

```bash
KEY="$(bash scripts/get_publishable_key.sh)" || KEY=
case "$KEY" in
  sb_publishable_?*) echo "key obtained" ;;
  *) echo "STOP: no usable publishable key. Do not run the probe -- a 200 or a 401 now means nothing."; KEY= ;;
esac
SUPABASE_URL="https://klrlpxysjsjpdkeqdhvl.supabase.co"
for t in facility_public ward_public lga_rollup; do
  printf '== %s READ  ' "$t"
  curl -s -o /dev/null -w 'HTTP %{http_code}\n' "$SUPABASE_URL/rest/v1/$t?select=*&limit=1" \
    -H "apikey: ${KEY:?no key -- refusing to probe}"
done
unset KEY SUPABASE_URL
```

The publication half. The first line waits silently for the connection string; the
last removes it from the shell.

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -c "select coalesce(string_agg(tablename, ', ' order by tablename), '(empty)') as published from pg_publication_tables where pubname = 'supabase_realtime';"
unset DATABASE_URL
```

**Expected BEFORE the apply** — MEASURED on `klrlpxysjsjpdkeqdhvl`, 2026-09-21:

- all three reads `HTTP 200`;
- `published` reads `facility_public, lga_rollup, ward_public`.

**If either already shows the post-018 answer, STOP.** It means 018 has been applied
already, or something else revoked those grants, and the apply below is not the
change you think it is.

- [x] On 2026-09-22, pre-apply reading taken and pasted, founder's run on `klrlpxysjsjpdkeqdhvl` (R-2026-09-22-52): `facility_public`, `ward_public` and `lga_rollup` each `HTTP 200`; `published` read `facility_public, lga_rollup, ward_public`; ledger `17`; the dry run printed exactly one `WOULD APPLY` line, `018_close_mirror_read_and_push_surfaces.sql`, and `1 migration(s) pending.` **Neither half showed the post-018 answer, so the apply below was the change it was thought to be.**

Apply it through this step like any other, then record the boundary below.

#### STOP — `018_close_mirror_read_and_push_surfaces.down.sql` is never applied here on anyone's own authority

**018 ships a full symmetric reversal, and applying it to the HOSTED project
re-opens the boundary this step closes.** It restores `SELECT` on
`public.facility_public`, `public.ward_public` and `public.lga_rollup` to `anon`
and `authenticated`, and puts all three back into the `supabase_realtime`
publication. The published key is in the browser bundle, so that is every visitor.

`ward_public` carries per-ward bed counts and their update times. A caller who can
poll it can accumulate the history this project does not publish, which is the
whole reason Sprint A1 exists.

- **The condition:** the hosted reversal is applied only under a founder ruling
  that names the reason. Not to unblock a deploy, not to make a test pass, not
  because a later migration failed and this looked like the way back.
- **While it is applied, no facility agreement may carry a history-is-private
  commitment.** If one already has been signed, the reversal is not available at
  all until that is resolved — the commitment is about the hosted database, and
  this makes it false.
- **Locally it is ordinary.** `tests/db/migration_018_round_trip.test.ts` applies
  it and puts it back on every run. The rule above is about the hosted project and
  nothing else.

**Nothing enforces this and nothing can** — a reversal is applied by a person with
a database URL, and no check inside this repository sits between them and `psql`.
The same paragraph is in the down file's own header, so it is met whether someone
arrives here or opens that file first.

#### E. AFTER THE APPLY — the 018 read-back

**Four items. Each states its PASS, its stop condition, and its failing half.**
Items 1 and 2 have theirs from block B above, taken minutes earlier on this same
project; items 3 and 4 carry their own.

**The first line asks for the apply time** — the timestamp of the run you just
did, UTC, e.g. `2026-09-21 21:05:00+00`. Item 3 needs it, and it is read in this
block rather than assumed from an earlier one.

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; printf 'apply time (UTC, e.g. 2026-09-21 21:05:00+00): '; read -r APPLY_TS; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v apply_ts="$APPLY_TS" <<'SQL'
select r.rolname, c.relname,
       has_table_privilege(r.rolname, 'public.' || c.relname, 'SELECT') as can_select
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  cross join (values ('anon'), ('authenticated')) as r(rolname)
 where n.nspname = 'public'
   and c.relname in ('facility_public', 'ward_public', 'lga_rollup')
 order by r.rolname, c.relname;

select count(*) as snapshot_rows_visible_to_service_role
  from public.snapshot_current;

select j.jobname,
       count(*) filter (where d.status = 'succeeded')                      as succeeded_after_apply,
       count(*) filter (where d.status = 'failed')                         as failed_after_apply,
       count(*) filter (where d.status not in ('succeeded', 'failed'))     as in_flight,
       max(d.start_time)                                                   as last_start
  from cron.job j
  left join cron.job_run_details d
    on d.jobid = j.jobid
   and d.start_time > :'apply_ts'::timestamptz
 where j.jobname in ('openbed_refresh_lga_rollup', 'openbed_regenerate_snapshot')
 group by j.jobname order by j.jobname;

begin;
set local role anon;
select count(*) as anon_can_read_snapshot from public.snapshot_current;
rollback;
SQL
unset DATABASE_URL APPLY_TS
```

**1. Neither client role can read a mirror.** PASS: `can_select` is `f` on all
**six** rows. **Stop condition:** any `t`. *Failing half: block B, where all three
reads returned 200 — the grant was there and is now gone.*

**2. The served path still works, and `anon` still cannot reach it.** PASS:
`snapshot_rows_visible_to_service_role` is greater than 0, **and the last statement
fails with `ERROR: permission denied for table snapshot_current`.** **Stop
condition:** 0 rows, or that last statement RETURNING A COUNT instead of erroring.

*The failing half is in the block, not claimed for it.* The error is the
demonstration: `snapshot_current` is service-role-only, so the same query that
succeeds for the connecting role must fail for `anon`. **The connecting role is
`postgres`, which is a member of `anon`** — `pg_has_role('postgres','anon','MEMBER')`
is `t` locally and on hosted — so `set local role anon` is available to it, and
verified locally before this block was written. The `rollback` still runs after the
aborted transaction, which is why the probe is last.

**3. The SECURITY DEFINER premise holds LIVE — this is the item that would catch a
real mistake.** 018 was written on the reasoning that every writer of the mirrors is
a `SECURITY DEFINER` function and so is unaffected by a revoke on `anon` and
`authenticated`. That is an argument until a job runs.

PASS: for **both** jobs, `succeeded_after_apply` is 1 or more and
`failed_after_apply` is 0. **Stop condition:** any `failed_after_apply` above 0, or
a `succeeded_after_apply` of 0 for either job six minutes after the apply — the
rollup runs every five minutes and the snapshot every minute.

- **`in_flight` is NOT a failure and is why it has its own column.** pg_cron writes
  six status values — `starting`, `running`, `sending`, `connecting`, `succeeded`,
  `failed` (`GetCronStatus` in `src/job_metadata.c`, pg_cron **v1.6.4**, the version
  this project runs). **Four of the six are non-terminal**, so at a one-minute
  cadence a run in flight at the moment you read is ordinary. An earlier draft of
  this step counted `status <> 'succeeded'` as failure and would have stopped the
  founder on a healthy system.
- **One `failed` on `openbed_refresh_lga_rollup` alone, beside succeeded runs, may
  be the documented lost race** — two overlapping refreshes make the second fail on
  the primary key and leave correct rows (recorded in 017's header, and in the jobs
  step above). Read again after the next tick; **a second `failed` is stopped and
  reported.** Any `failed` on `openbed_regenerate_snapshot` stops at the first.
- **Only runs AFTER the apply count.** The filter is on `start_time`, so the
  thousands of healthy runs before it neither mask a new failure nor supply a pass.

**4. The public path is unchanged, end to end.**

```bash
curl -sS -o /dev/null -D - https://openbed.ng/beds.json | grep -i -E '^HTTP|^content-type|^x-openbed-edge-cache|^cf-ray'
curl -sS https://openbed.ng/version.json
```

PASS: `HTTP/2 200`, `content-type: application/json; charset=utf-8`, and
`/version.json` quoted in the report. **Stop condition:** anything else — in
particular a body beginning `{"error":`. **018 must be invisible from the outside;
that is the claim.** *Failing half: section 6 of the Pages runbook carries its own, and
the `x-openbed-edge-cache` marker gives a second value on demand.*

- [x] 018 read-back taken and pasted, 2026-09-22, founder's run on `klrlpxysjsjpdkeqdhvl` (R-2026-09-22-52). **Item 1:** `can_select` is `f` on all six rows — `anon` and `authenticated` × the three mirrors. **Item 2:** `snapshot_rows_visible_to_service_role` is `1440`, and the `anon` probe failed with `ERROR: permission denied for table snapshot_current`, the `rollback` running after it as designed. **Item 3:** `openbed_refresh_lga_rollup` 3 succeeded / 0 failed / 0 in flight, last start `2026-09-22 05:55:00.038948+00`; `openbed_regenerate_snapshot` 16 succeeded / 0 failed / 0 in flight, last start `2026-09-22 05:56:00.010272+00` — **so the SECURITY DEFINER premise 018 was written on is confirmed LIVE, not argued.** **Item 4:** `/beds.json` `HTTP/2 200`, `content-type: application/json; charset=utf-8`, `x-openbed-edge-cache: miss`, `cf-ray … -CDG`; `/version.json` commit `76fe917933df113626dffacac585ed0e3f7bf3b4`, `dirty false` — **018 is invisible from the outside, which is the claim.**

**For the next apply (019) the count is 19**, with the apply's date and the
ruling that records it written in before pasting. As printed below the date and
ruling are placeholders, and the recorder refuses a malformed date, so an unedited
paste fails loudly rather than recording anything. The invocations that recorded
the boundary so far: `node scripts/freeze_applied_migrations.mjs 16 2026-09-16 R-2026-09-16-02`
(001-016), `node scripts/freeze_applied_migrations.mjs 17 2026-09-17 R-2026-09-17-01`
(001-017) and `node scripts/freeze_applied_migrations.mjs 18 2026-09-22 R-2026-09-22-52`
(001-018).

> **THERE IS NO PLACEHOLDER TO MOVE, AND THERE USED TO BE — removed 2026-09-22 by
> R-2026-09-22-53.** Until then this step said: *"In the same change, move the
> placeholder in `tests/compliance/frozen_migrations.test.ts`'s unfrozen-migration
> test to the next number."* **That leg now DERIVES its number from
> `database/migrations/applied-hosted.json`**, so recording a boundary moves it by
> definition and there is nothing left to carry.
>
> **Why it went rather than being guarded, because the reason is the interesting
> part** (R-2026-09-22-52 B2, Clause 5). The instruction used to justify itself:
> *"A placeholder named after the migration just recorded is an edit to a frozen
> file, and the test reds (observed 2026-09-17, when 017 was recorded)."* **True on
> 2026-09-17 and false from the moment it was acted on** — the red that day was
> `frozen migration 017_snapshot_schedule.sql CHANGED`, and it fired because the
> placeholder was then literally named after a real frozen migration. The fix that
> day renamed it to the distinct `NNN_placeholder.sql` form, **and that same rename
> removed the mechanism the sentence cited.**
>
> MEASURED 2026-09-22 against the boundary at 18: a placeholder left at
> `018_placeholder.sql` passed 7 of 7; `016_placeholder.sql` and
> `017_placeholder.sql` red; `018_close_mirror_read_and_push_surfaces.sql` reds with
> `CHANGED`. **Whether a stale placeholder reddened was an alphabetical accident** —
> the prefix check only notices one that sorts BEFORE the real migration at its own
> number, and `c` < `p` < `s`. So the hand-carried step was unenforced from
> 2026-09-17 onward, and nothing would have reported it being skipped.

```bash
node scripts/freeze_applied_migrations.mjs 19 YYYY-MM-DD R-YYYY-MM-DD-NN
```

- **PASS:** it prints the count it recorded, and the first and last file. Commit
  the updated `database/migrations/applied-hosted.json` in the pull request that
  records this apply.
- **A refusal is a stop condition, not a nudge to pass a different number.** It
  means the repository and hosted are not at the same point: either a migration
  is in the repo and unapplied, or hosted ran a file this checkout does not hold.
- **Never run this to green a failing `frozen_migrations` test.** That test fails
  because an applied migration was edited, and the fix for that is a new
  migration.

- [x] Frozen boundary recorded, 2026-09-16: 16 migrations, `001_app_schema_and_migration_ledger.sql` first, `016_snapshot.sql` last
- [x] Frozen boundary recorded, 2026-09-17: 17 migrations, `001_app_schema_and_migration_ledger.sql` first, `017_snapshot_schedule.sql` last (R-2026-09-17-01), with the frozen_migrations placeholder moved to 018 in the same change
- [x] Frozen boundary recorded, 2026-09-22: 18 migrations, `001_app_schema_and_migration_ledger.sql` first, `018_close_mirror_read_and_push_surfaces.sql` last (R-2026-09-22-52), with the frozen_migrations placeholder moved to 019 in the same change. `ledger_rows: 18`, matching the `18` read from hosted `app.schema_migrations` in the apply session; the recorder would have refused any other number.
- [x] Frozen boundary recorded, 2026-10-07: 30 migrations, `001_app_schema_and_migration_ledger.sql` first, `030_truncate_guard_audit_tables.sql` last (R-2026-09-30-208 GH), recorded by `node scripts/freeze_applied_migrations.mjs 30 2026-10-07 R-2026-09-30-208`. `ledger_rows: 30`. On 2026-10-07 the founder's second dry run (fence 5 of "030's apply") pasted a tail reading `0 migration(s) pending.`; the lines above the tail were not pasted, so the `30` is the count of forward files in the repository at `e364cc1` with nothing pending, and is not a ledger row count read from hosted. 030's sha256 is the tracked file's at `e364cc1`, the checkout the founder ran from; the file is unchanged since the commit that added it.
- [x] Frozen boundary recorded, 2026-12-29: 33 migrations, `001_app_schema_and_migration_ledger.sql` first, `033_session_limits.sql` last (R-2026-09-30-233 HF), recorded by `node scripts/freeze_applied_migrations.mjs 33 2026-12-29 R-2026-09-30-233`. `ledger_rows: 33`, matching the thirty-three `already applied` lines of the founder's second dry run (step 6 of "033's apply") and the 33 ledger rows Cowork read on hosted at 04:14 UTC. 033's sha256 is the tracked file's at `e965886`, the checkout the founder ran from.
- [x] Frozen boundary recorded, 2026-12-27: 32 migrations, `001_app_schema_and_migration_ledger.sql` first, `032_backup_role.sql` last (R-2026-09-30-225 GX), recorded by `node scripts/freeze_applied_migrations.mjs 32 2026-12-27 R-2026-09-30-225`. `ledger_rows: 32`, matching the thirty-two `already applied` lines of the founder's second dry run (step 6 of "032's apply") and the 32 ledger rows Cowork read on hosted at 04:13 UTC. 032's sha256 is the tracked file's at `d5732cd`, the checkout the founder ran from.
- [x] Frozen boundary recorded, 2026-10-08: 31 migrations, `001_app_schema_and_migration_ledger.sql` first, `031_facility_address.sql` last (R-2026-09-30-215 GN), recorded by `node scripts/freeze_applied_migrations.mjs 31 2026-10-08 R-2026-09-30-215`. `ledger_rows: 31`. On 2026-10-08 the founder's second dry run (fence 5 of "031's apply") pasted a tail reading `0 migration(s) pending.`; the lines above the tail were not pasted, so the `31` is the count of forward files in the repository at `0e287fc` with nothing pending, and is not a ledger row count read from hosted. 031's sha256 is the tracked file's at `0e287fc`, the checkout the founder ran from; the file is unchanged since the commit that added it (`de640cf`).
- [x] Frozen boundary recorded, 2026-10-06: 29 migrations, `001_app_schema_and_migration_ledger.sql` first, `029_facility_reporting_approval.sql` last (R-2026-09-30-203 GC), recorded by `node scripts/freeze_applied_migrations.mjs 29 2026-10-06 R-2026-09-30-203`. `ledger_rows: 29`. On 2026-10-06 the founder's second dry run (fence 5 of "029's apply") pasted a tail reading `already applied : 029_facility_reporting_approval.sql` and `0 migration(s) pending.`; the lines above the tail were not pasted. 029's sha256 is the tracked file's at `55fa3bc`, the checkout the founder ran from; the file is unchanged since the commit that added it.
- [x] Frozen boundary recorded, 2026-09-30: 28 migrations, `001_app_schema_and_migration_ledger.sql` first, `028_operator_scheduler_status.sql` last (R-2026-09-30-177 FA-5 b), recorded by `node scripts/freeze_applied_migrations.mjs 28 2026-09-30 R-2026-09-30-177`. `ledger_rows: 28`, matching the twenty-eight `already applied` lines of the founder's second dry run (fence 5 of "028's apply"). 028's sha256 is the tracked file's at `7b71b28`, the checkout the founder ran from; the file is unchanged since the commit that added it.
- [x] Frozen boundary recorded, 2026-09-30: 27 migrations, `001_app_schema_and_migration_ledger.sql` first, `027_scheduler_status.sql` last (R-2026-09-30-175 EY-1), recorded by `node scripts/freeze_applied_migrations.mjs 27 2026-09-30 R-2026-09-30-175`. `ledger_rows: 27`, matching the twenty-seven `already applied` lines of the founder's second dry run (fence 5 of "027's apply"). 027's sha256 is the tracked file's at `89c74b0`, the checkout the founder ran from. The recorder ran BEFORE 028's file was added to this change, because it refuses any row count other than the number of forward files.
- [x] Frozen boundary recorded, 2026-09-28: 26 migrations, `001_app_schema_and_migration_ledger.sql` first, `026_facility_reporter_and_checks.sql` last (R-2026-09-28-149 DY-1), recorded by `node scripts/freeze_applied_migrations.mjs 26 2026-09-28 R-2026-09-28-149`. `ledger_rows: 26`, matching the twenty-six `already applied` lines of the founder's second dry run (fence 5 of "025 and 026's apply"). 025's and 026's sha256 are the tracked files' at `cd05de1`, the checkout the founder ran from.
- [x] Frozen boundary recorded, 2026-09-27: 24 migrations, `001_app_schema_and_migration_ledger.sql` first, `024_retention_jobs.sql` last (R-2026-09-27-139 DO-1 a), recorded by `node scripts/freeze_applied_migrations.mjs 24 2026-09-27 R-2026-09-27-139`. `ledger_rows: 24`, matching the twenty-four `already applied` lines of the founder's second dry run (fence 5 of "024's apply"). 024's sha256 is the tracked file's at `3623d2b`, the checkout the founder ran from.
- [x] Frozen boundary recorded, 2026-09-25: 23 migrations, `001_app_schema_and_migration_ledger.sql` first, `023_operator_register_location_and_phone.sql` last (R-2026-09-25-105), recorded by `node scripts/freeze_applied_migrations.mjs 23 2026-09-25 R-2026-09-25-105`. `ledger_rows: 23`, matching the twenty-three `already applied` lines of the founder's second dry run (fence 5 of the one run that applied 022 and 023 together, R-2026-09-25-103). 022's and 023's sha256 are the tracked files' at `06fe479`, the checkout the founder ran from.
- [x] Frozen boundary recorded, 2026-09-24: 21 migrations, `001_app_schema_and_migration_ledger.sql` first, `021_facility_agreement_and_contact_write.sql` last (R-2026-09-24-85). `ledger_rows: 21`, matching the twenty-one `already applied` lines of the founder's second dry run (fence 5 of "021's apply").
- [x] Frozen boundary recorded, 2026-09-24: 20 migrations, `001_app_schema_and_migration_ledger.sql` first, `020_operator_functions_and_listing.sql` last (R-2026-09-24-77). `ledger_rows: 20`, matching the twenty `already applied` lines of the founder's second dry run (fence 5). That dry run is BB-1's replacement for a `count(*)`, so this is read from the ledger through the runner, not counted directly.
- [x] Frozen boundary recorded, 2026-09-23: 19 migrations, `001_app_schema_and_migration_ledger.sql` first, `019_snapshot_single_read_and_mirror_integrity.sql` last (R-2026-09-23-69). `ledger_rows: 19`, matching the `19` the founder read from hosted `app.schema_migrations` after the apply. No placeholder was moved by hand: since R-2026-09-22-53 `tests/compliance/frozen_migrations.test.ts` derives it from this boundary, so it is now 020.

### 020's apply — the public output must not change (R-2026-09-24-73 BA-2)

**Run on 2026-09-24** by the founder from a deploy checkout at `4a6a9e9`, each fence
read back by Cowork (R-2026-09-24-77). The readings are in the checkbox at the end of
this step. Fences 1 to 5 read as they must. Fence 6 read STOP on one function,
`public.rls_auto_enable()`, which is Supabase's, and BE-1 ruled it into the fixture's
`hosted_only` section. **Fence 6 alone was re-run on 2026-09-24, from a checkout at
`f1d3a1f` with that ruling merged, and read PASS (R-2026-09-24-80). 020's apply is
complete.** The fences are kept below as the procedure that was run. The -45 gate is
unaffected: 020 creates no facility and no ward_account row, and none may be created
on hosted until step 4b reads clear.

**What 020 must not do.** It adds `app.facility.listed_at`, and it restates the two
functions that decide what is public so that they require it. Existing facilities
take `listed_at` from a column default, not from an UPDATE, so no projection trigger
fires and no public row changes (-71 B1). The reading below checks that on hosted:
`/beds.json`, `facility_public`, `ward_public` and `lga_rollup`, before and after.
`scripts/readback_public_output.sh` reads all four, and its header says how.

**The comparison holds while wards publish, since 2026-12-26 (R-2026-09-30-221 GT, D).**
The before-reading records the newest ward report. In the after-reading, a ward that has
reported since is **named on a `MOVED` line and left out**. Every other ward, and every
facility row, must read exactly as it did. A ward that changed with no report of its own
is a STOP. If any ward moved, the area totals are printed on a `REPORT` line and not
compared, because they add wards up.

- **Make no change in the admin app from ten minutes before the before-reading until the
  after-reading has passed.** An operator's edit is not a ward report, so it reads as STOP.
- **`WAIT:` is not a verdict.** A ward reported moments ago, or the page is still serving
  a snapshot from before the apply. Wait as long as the line says and run the same command
  again. No baseline was taken and nothing was compared.

*Restated 2026-12-26.* Until then this said the comparison "is valid only while no ward can
publish (R-2026-09-24-74 BB-3)", which means while no ward account existed, and that an
apply after go-live needed a different reading, designed then. This is that reading. **It
was first used on hosted at 032's apply, on 2026-12-27, and read `PASS` with none `MOVED` (R-2026-09-30-225 GX; until then this said it had not yet been used).** The hosted records below
that quote the old condition are records of runs made with the old reading, and stand.

**Six fences, in this order. A stop condition never shares a fence with the step it
gates.** Each fence waits silently at its `read -rs` line for the connection string,
and removes it again on its last line.

**1. The dry run.** The same command as the dry run at the top of this step, and the
same stop condition: the list at the top of this step, which today names exactly one
file, `020_operator_functions_and_listing.sql`. **Anything else: stop and report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/run_migrations.sh --dry-run
unset DATABASE_URL
```

**2. The before-reading.** It prints five lines and then a line beginning
`FINGERPRINT`. **Keep that line.** It is long, about 27 characters for each public ward,
and it carries its own checksum, so a paste that lost part of it is refused. The reading
ends `RECORDED:` and exits 0, without a verdict, because a verdict needs something to
compare with. **A `STOP:` or `ERROR:` here means do not apply. `WAIT:` means run it
again as it says, and do not apply until it reads `RECORDED:`.** *(Restated 2026-12-26:
until then it printed four lines and the fingerprint held no wards.)*

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/readback_public_output.sh https://openbed.ng
unset DATABASE_URL
```

**3. The apply.** Only after fences 1 and 2 have both read as they must.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/run_migrations.sh
unset DATABASE_URL
```

**4. The after-reading.** The same command, with the fingerprint from fence 2 in
single quotes. The before-reading prints this command with the value already in it,
so copy that line and do not retype the fingerprint.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/readback_public_output.sh https://openbed.ng 'PASTE-THE-FINGERPRINT-HERE'
unset DATABASE_URL
```

- **PASS:** the last line begins `PASS:`, and every part reads `ok`, except a ward named
  `MOVED` and area totals on a `REPORT` line. **Record the `MOVED` lines with the run.**
- **PASS (NO WARD COMPARED)** means every public ward reported between the two readings.
  The facility rows were compared and held. Nothing is shown about the ward rows, and the
  record of the run says so.
- **PASS (VACUOUS FOR B1)** is what an empty project reads: nothing public before or
  after. On 2026-09-23, read-back 6 of the dashboard deploy read a body beginning
  `{"v":9371,"wards":[],"facilities":[]` (the -70 step (a) note), so this is the
  expected answer at 020's apply. It shows that the apply
  created no public row. It cannot show that it changed none, because there was
  nothing to change. That half is `tests/db/migration_020_round_trip.test.ts`.
- **STOP:** a part reads `WRONG`. Run nothing further, and paste the whole output
  back. **Do not apply 020's down migration on your own authority.**

**5. The second dry run (R-2026-09-24-74 BB-1).** On 2026-09-24 it was run as written
and read as it must. Not a row count. A count of 20
would say how many ledger rows exist, not which ones, and not that nothing is still
pending. **Stop condition:** twenty `already applied` lines, naming
`001_app_schema_and_migration_ledger.sql` through
`020_operator_functions_and_listing.sql`, no `WOULD APPLY` line, and a last line of
`0 migration(s) pending.` **Anything else: stop and report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/run_migrations.sh --dry-run
unset DATABASE_URL
```

**6. Who can execute what (R-2026-09-24-74 BB-2).** Supabase grants EXECUTE on every
new function to anon, authenticated and service_role by default, and 020 is correct
only if its REVOKEs removed those grants on hosted. No local test can show that.
Corrected 2026-09-30 (R-2026-09-30-175 EY-1): the grant the three roles hold on a new
function comes from PostgreSQL's built-in EXECUTE for PUBLIC and, for functions
`supabase_admin` creates in public, from its own named default as well. The founder's
nine-row read of the hosted default ACL for functions on 2026-09-30 shows no global
default, and every named grant to those roles sits in `supabase_admin`'s rows (and in
`postgres`'s row for storage), never in `postgres`'s row for public, which reads
`{postgres=X/postgres}`. A per-schema default only adds to PUBLIC's grant and cannot
remove it, so `REVOKE ... FROM PUBLIC` is the load-bearing line in every migration that
grants, and the by-name REVOKEs are a second barrier.
`scripts/readback_function_grants.sh` reads, for every function in `app`,
`graphql_public` and `public`, which of the three roles can execute it. It compares
the answer with `packages/fixtures/function-grants.json`, the same file the D3
closed-list test derives its list from.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/readback_function_grants.sh
unset DATABASE_URL
```

- **PASS:** the last line begins `PASS:`, and every function reads `ok`. Among them:
  `app.provision_begin(uuid, text, text) EXECUTE: none` and
  `app.provision_complete(uuid, uuid) EXECUTE: none`.
- **STOP:** a function reads `WRONG`. The line names the function, the roles read and
  the roles expected. Run nothing further, and paste the whole output back.
  **The comparison is exact.** A function hosted has and this repository does not,
  such as one Supabase added, also reads STOP. That STOP changes nothing, because
  this only reads, but it needs a ruling before anything else runs.

**Afterwards:** the frozen boundary is recorded as above with `20`, in the change
that records this apply, not in the session that runs it.

### 021's apply — the same six fences, fence 6 after the apply (R-2026-09-24-78 BF-2)

**Run on 2026-09-24** by the founder from a deploy checkout at `f6889d4`, each fence
read back by Cowork (R-2026-09-24-85). All six read as they must; the readings are in
the checkbox at the end of this step. The fences are kept below as the procedure that
was run. The -45 gate is unaffected: 021 creates no facility and no ward_account row.

**Between 021's merge and its apply, fence 6 is NOT run.** From that merge,
`packages/fixtures/function-grants.json` names 021's functions, and hosted does not
have them yet. Fence 6 would read each of them as absent, and STOP for a reason that
is only the order of events.

**Run the six fences of "020's apply" above, in the same order, with these
expectations for 021.** The fences are the procedure. Only what each must read
changes:

1. **The dry run:** the list at the top of this step, which on 2026-09-24 named
   exactly one file, `021_facility_agreement_and_contact_write.sql`. Anything else:
   stop and report.
2. **The before-reading:** as for 020. Keep the `FINGERPRINT` line. The before/after
   comparison still holds, because no ward can publish yet (-74 BB-3).
3. **The apply:** as for 020. 021's two pre-checks refuse to apply, each naming the
   count, if any contact row carries `agreement_accepted_at` (-78 BF-1 a), or if any
   listed facility has no agreement row (`LISTED_WITHOUT_AGREEMENT`, -83 BK-1 b).
   Hosted has neither: it holds no facility.
4. **The after-reading:** as for 020. `PASS (VACUOUS FOR B1)` is expected while
   hosted is empty. 021 writes no projected table.
5. **The second dry run:** twenty-one `already applied` lines, naming
   `001_app_schema_and_migration_ledger.sql` through
   `021_facility_agreement_and_contact_write.sql`, no `WOULD APPLY` line, and the
   same last line as 020's fence 5, saying nothing is pending. Not "the list at the
   top of this step": that list is restated only in the change that records this
   apply, so when this fence runs it still names 021. Anything else: stop and report.
6. **Who can execute what, AFTER the apply and never before:** as for 020. Every
   function in `packages/fixtures/function-grants.json`'s main section reads `ok`,
   including 021's `operator_register`, `operator_record_contact`,
   `operator_record_agreement` and `operator_get_contact`, each `authenticated`.
   `public.rls_auto_enable()` reads `ok` under `(hosted-only)`. 020's
   `operator_list_facilities` is gone (dropped by 021), so it must not appear at
   all: if it does, it reads `WRONG` as a function the fixture does not name.

**Afterwards:** the frozen boundary is recorded with `21`, in the change that records
this apply.

### 022's apply — the same six fences; required before the operator bootstrap (R-2026-09-24-90 BR-1 f)

**Run on 2026-09-25, TOGETHER WITH 023 IN ONE RUN** (R-2026-09-25-103 CE-1), by the
founder from a checkout at `06fe479`, each fence read back by Cowork (R-2026-09-25-105).
All six read as they must; the readings are in the checkbox at the end of this step. The
fences are kept below as the procedure that was run, with the three that expected 022
alone marked superseded.

**Why together:** `scripts/run_migrations.sh` takes only `--dry-run` and a root, and
applies EVERY pending file in order, each in its own transaction. It cannot apply 022
alone, so with 022 and 023 both pending, fence 1 below would have stopped a correct
project. **That contradiction was mine:** the change that added 023 (R-2026-09-24-98 BZ-2 c)
restated step 5's list to two pending and left fence 1 below expecting one file.

It had to be complete before H6's operator bootstrap: the bootstrap goes through 022's
`app.provision_begin`, and on 021's body a re-run of it would open a second operator
invite. The -45 gate is unaffected: 022 creates no facility and no ward_account row.

**What 022 changes** (its header says why): a partial unique index allowing at most one
active `PLATFORM_ADMIN`, an operator arm in `app.provision_begin`, and reactivation plus
refusals named by constraint in `app.provision_complete`. No table, no column, no
public function, no grant.

**Run the six fences of "020's apply" above, in the same order, with these
expectations for 022.** The fences are the procedure. Only what each must read
changes:

1. **The dry run:** the list at the top of this step, which names exactly one file,
   `022_one_operator_and_reactivation.sql`. Anything else: stop and report.
   *Restated 2026-09-25 (R-2026-09-25-105): superseded by R-2026-09-25-103 CE-1, and
   kept as written.* With 023 in the repository the correct dry run named two files,
   022 and then 023, and this fence would have stopped it. The run followed CE-1:
   twenty-one `already applied` lines, the two `WOULD APPLY` lines, and a count of two.
2. **The before-reading:** as for 020. Keep the `FINGERPRINT` line. The before/after
   comparison still holds, because no ward can publish yet (-74 BB-3).
3. **The apply:** as for 020. 022's pre-check refuses to apply, naming the count
   (`PLATFORM_ADMIN_DUPLICATES`), if more than one active `PLATFORM_ADMIN` exists.
   Hosted holds no `ward_account` row at all.
4. **The after-reading:** as for 020. `PASS (VACUOUS FOR B1)` is expected while
   hosted is empty. 022 writes no projected table.
5. **The second dry run:** twenty-two `already applied` lines, naming
   `001_app_schema_and_migration_ledger.sql` through
   `022_one_operator_and_reactivation.sql`, no `WOULD APPLY` line, and the same last
   line as 020's fence 5, saying nothing is pending. Not "the list at the top of this
   step": that list is restated only in the change that records this apply, so when
   this fence runs it still names 022. Anything else: stop and report.
   *Restated 2026-09-25 (R-2026-09-25-105): superseded by R-2026-09-25-103 CE-1, and
   kept as written.* One run applied 022 and 023, so the second dry run read
   twenty-three `already applied` lines, 001 through 023, as 023's fence 5 below
   expects; twenty-two was never a state hosted was in.
6. **Who can execute what:** as for 020, run after the apply for the same order as
   every other apply. **Unlike 021, it reads the same before and after:** 022 adds
   no function and changes no grant, and a replaced function keeps its ACL, so
   `packages/fixtures/function-grants.json` is unchanged by PR A.
   `app.provision_begin(uuid, text, text)` and `app.provision_complete(uuid, uuid)`
   read `EXECUTE: none`, and `public.rls_auto_enable()` reads `ok` under
   `(hosted-only)`. Anything else: stop and report.

**Its down migration is never applied here on anyone's own authority.** It refuses
while an active `PLATFORM_ADMIN` exists (`OPERATOR_INDEX_IN_USE`, R-2026-09-24-91 BS-1 a),
because from then on the index is the only guard against a second operator.

**Afterwards:** the frozen boundary is recorded with `22`, in the change that records
this apply. *Restated 2026-09-25 (R-2026-09-25-105): superseded. The boundary went from
21 to 23 in one step, recorded with `23` in that change.*

### 023's apply — the same six fences; after 022's, and required before H6 (R-2026-09-24-98 BZ-2 d)

**Run on 2026-09-25, in the same run as 022** (R-2026-09-25-103 CE-1; see 022's apply
above), each fence read back by Cowork (R-2026-09-25-105). The readings are in the
checkbox at the end of this step. The fences are kept below as the procedure; fence 1,
which expected 023 alone, is marked superseded.

It had to be applied before H6 (section 12): the admin app's edit form prefills a facility's latitude,
longitude and public phone from `public.operator_register()`, and on 021's body those
three keys are absent, so every register row reads as unreadable. The -45 gate is
unaffected: 023 writes no row.

**What 023 changes** (its header says why): `public.operator_register()` gains `lat`,
`lng` and `public_phone_e164` on each facility, and nothing else. Its body is 021's with
three keys added; the signature, return type and grants are unchanged. All three are
already public output for a listed facility (008:109-110), so no new personal data is
exposed. No table, no column, no new function, no grant.

**Run the six fences of "020's apply" above, in the same order, with these
expectations for 023.** Only what each must read changes:

1. **The dry run:** exactly one `WOULD APPLY` line, naming
   `023_operator_register_location_and_phone.sql`, because 022 was applied first.
   If 022 is still pending, stop: apply 022 first, by its own section. Anything else:
   stop and report.
   *Restated 2026-09-25 (R-2026-09-25-105): this fence and its "If 022 is still
   pending, stop" are superseded by R-2026-09-25-103 CE-1, and kept as written.* 022
   could not be applied first by its own section, because the runner applies every
   pending file. The one run's dry run named 022 and then 023.
2. **The before-reading:** as for 020. Keep the `FINGERPRINT` line.
3. **The apply:** as for 020. 023 has no pre-check; it replaces one function.
4. **The after-reading:** as for 020. `PASS (VACUOUS FOR B1)` is expected while
   hosted is empty. 023 writes no projected table.
5. **The second dry run:** twenty-three `already applied` lines, naming
   `001_app_schema_and_migration_ledger.sql` through
   `023_operator_register_location_and_phone.sql`, no `WOULD APPLY` line, and the same
   last line as 020's fence 5, saying nothing is pending. Anything else: stop and
   report.
6. **Who can execute what:** as for 020, run after the apply. **It reads the same
   before and after:** 023 replaces `public.operator_register()` with the same
   signature, and a replaced function keeps its ACL, so
   `packages/fixtures/function-grants.json` is unchanged by PR C.
   `public.operator_register()` reads `authenticated`, and `public.rls_auto_enable()`
   reads `ok` under `(hosted-only)`. Anything else: stop and report.

**Its down migration is never applied here on anyone's own authority.** It restores
021's body, and the admin app's edit form would then read every facility as unreadable.

**Afterwards:** the frozen boundary is recorded with `23`, in the change that records
this apply. On 2026-09-25 it was (R-2026-09-25-105).

### 024's apply — the retention jobs; two auth readings around the same six fences (R-2026-09-26-136 DL-2 i)

**Run on 2026-09-27** by the founder from the deploy checkout at `3623d2b` (#90's merge),
first in DL's after-merge order, before any redeploy; each reading was read back by
Cowork from the founder's pasted terminal output (R-2026-09-27-139 DO-1 a). The readings
are in the checkbox at the end of this step. Claude Code ran nothing hosted.
*Restated 2026-09-27 (R-2026-09-27-139): until then this read "Not yet run."*

**What 024 changes** (its header says why). It adds `app.ward_account.login_erased_at`,
with a CHECK that an erased row is never active. It adds a CHECK on `app.audit_log` so
that an erasure's row names the ward and never the account. It adds three owner-only
functions, `app.erase_lapsed_ward_logins()`, `app.prune_ended_auth_sessions()` and
`app.check_withdrawn_facility_accounts()`, and three pg_cron jobs that run them daily as
`postgres`: `openbed_erase_lapsed_ward_logins` at 02:17 UTC,
`openbed_prune_ended_auth_sessions` at 02:27 UTC, and
`openbed_check_withdrawn_facility_accounts` at 02:37 UTC. It adds the
`LOGIN_ERASED` refusal to `app.provision_complete`, and restates the comment on
`app.facility_contact` for G1. It writes no public row. The -45 gate is unaffected:
024 creates no facility and no ward_account row.

**What the jobs delete, and why these readings come first.** The first job deletes the
`auth.users` row, with its sessions and refresh tokens, of a ward account deactivated
more than 29 days ago. The second deletes every sign-in session that ended more than
29 days ago. **A 29-day threshold with a daily run** means every deletion lands within
30 days of the event, which is the privacy notice's promise. A 30-day threshold
deleted on day 30 or 31 (R-2026-09-27-137 DM-1). The third job deletes nothing: it
fails while an account is still active at a facility withdrawn more than 30 days ago. On hosted today the one `auth.users` row is the operator's, which is
never erased. So the count must read 1 before the apply and 1 after it.

**A. The auth reading, before.** It only reads. **It must read, in this order:** `1`;
`0`; `t|t|t`; `auth.identities|c`; `auth.one_time_tokens|c`.

- The first line is the number of `auth.users` rows: the operator alone.
- The second is `auth.audit_log_entries`. That table stores IP addresses and prunes
  nothing, and it is off on hosted (Cowork's reading, 2026-09-26: 0 rows while the
  operator has signed in). **Any value other than `0` is a STOP to report.** 024 does
  not prune that table.
- The third is `postgres`'s DELETE on `auth.users`, `auth.sessions` and
  `auth.refresh_tokens`, which the jobs need. Cowork observed all three held on
  2026-09-26. This line reads them again, on the day.
- The last two say that `auth.identities` and `auth.one_time_tokens` go with their
  user by `ON DELETE CASCADE` (`c`). Both carry the address. 024 deletes refresh tokens
  and sessions explicitly, and relies on this cascade for these two alone.
- **Any other reading: stop and report, and do not apply.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select count(*) from auth.users"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select count(*) from auth.audit_log_entries"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select has_table_privilege('postgres', 'auth.users', 'DELETE'), has_table_privilege('postgres', 'auth.sessions', 'DELETE'), has_table_privilege('postgres', 'auth.refresh_tokens', 'DELETE')"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select conrelid::regclass, confdeltype from pg_constraint where confrelid = 'auth.users'::regclass and conrelid in ('auth.identities'::regclass, 'auth.one_time_tokens'::regclass) order by 1"
unset DATABASE_URL
```

**Then run the six fences of "020's apply" above, in the same order, with these
expectations for 024.** Only what each must read changes:

1. **The dry run:** exactly one `WOULD APPLY` line, naming `024_retention_jobs.sql`,
   and the count the list at the top of this step states. Anything else: stop and
   report.
   *Restated 2026-09-27 (R-2026-09-27-139 DO-1 a): run, and kept as written.* The list
   at the top of this step now states the state after this apply; when this fence ran
   it stated `1 migration(s) pending.`, which is what the fence read (the dated
   2026-09-27 run below).
2. **The before-reading:** as for 020. Keep the `FINGERPRINT` line.
3. **The apply:** as for 020. 024 has no pre-check. It schedules two jobs, and they are
   live from the moment it commits.
4. **The after-reading:** as for 020. `PASS (VACUOUS FOR B1)` is expected while hosted
   lists no facility. 024 writes no projected table.
5. **The second dry run:** twenty-four `already applied` lines, naming
   `001_app_schema_and_migration_ledger.sql` through `024_retention_jobs.sql`, no
   `WOULD APPLY` line, and the same last line as 020's fence 5, saying nothing is
   pending. Anything else: stop and report.
6. **Who can execute what:** as for 020, run after the apply. Three lines are new:
   `app.check_withdrawn_facility_accounts() EXECUTE: none`,
   `app.erase_lapsed_ward_logins() EXECUTE: none` and
   `app.prune_ended_auth_sessions() EXECUTE: none`, because
   `packages/fixtures/function-grants.json` gains all three, owner-only. Every other line
   reads as before, and `public.rls_auto_enable()` reads `ok` under `(hosted-only)`.
   Anything else: stop and report.

**B. The auth reading and the jobs, after.** **It must read `1`,** the same count as
fence A, and then exactly these five lines: the three retention jobs and 017's two.

```
openbed_check_withdrawn_facility_accounts|37 2 * * *|select app.check_withdrawn_facility_accounts()|postgres|t
openbed_erase_lapsed_ward_logins|17 2 * * *|select app.erase_lapsed_ward_logins()|postgres|t
openbed_prune_ended_auth_sessions|27 2 * * *|select app.prune_ended_auth_sessions()|postgres|t
openbed_refresh_lga_rollup|*/5 * * * *|select app.refresh_lga_rollup()|postgres|t
openbed_regenerate_snapshot|* * * * *|select app.regenerate_snapshot()|postgres|t
```

**Any other count, a missing or doubled job, or a job not active: stop and report.**
Two rows under one job name is 017's Condition F failing. A sixth row is a job this
repository does not schedule. *Restated 2026-09-27 (R-2026-09-27-137 DM-2 d): until then
this read four lines, before the third retention job existed.*

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select count(*) from auth.users"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select jobname, schedule, command, username, active from cron.job where jobname like 'openbed_%' order by jobname"
unset DATABASE_URL
```

**A missed withdrawal step is seen in `cron.job_run_details` (R-2026-09-27-137 DM-2).**
`openbed_check_withdrawn_facility_accounts` fails, naming the count, while any account
is still active at a facility withdrawn more than 30 days ago; it deletes nothing.
Observed locally on 2026-09-27: a pg_cron job that raises is recorded as `failed` with
its message, while a WARNING reaches only the server log. It is read at 12.5 step 5.
*Restated 2026-09-27: until DM-2 the erasure raised a WARNING for this, and this
paragraph said the step showed only in the Postgres log.*

**Its down migration is never applied here on anyone's own authority.** It refuses
while any login is marked erased (`LOGINS_ERASED`), because from the first erasure the
column and its CHECK are the only guard against reactivating an erased login.

**Afterwards:** the frozen boundary is recorded with `24`, in the change that records
this apply. On 2026-09-27 it was (R-2026-09-27-139).

- [x] On 2026-09-27, 024 applied, from the deploy checkout at `3623d2b` (#90's merge; Cowork's reading of the founder's pasted terminal output, read in full, R-2026-09-27-139 DO-1 a). A: `1` | `0` | `t|t|t` | `auth.identities|c` | `auth.one_time_tokens|c`. Fence 1: twenty-three `already applied`, `WOULD APPLY` `024_retention_jobs.sql`, "1 migration(s) pending." Fence 2: `FINGERPRINT beds.json=0/0:543f06c0b0c4,facility_public=0:d41d8cd98f00,ward_public=0:d41d8cd98f00,lga_rollup=0:d41d8cd98f00`, taken twice, identical. Fence 3: "Applying 024_retention_jobs.sql", the two expected DROP-IF-EXISTS NOTICEs, `cron.schedule` ids 3, 4 and 5, "Migrations complete (1 applied this run)." Fence 4: all four `ok`, "PASS (VACUOUS FOR B1)". Fence 5: twenty-four `already applied` (001 to 024), "0 migration(s) pending." Fence 6: PASS; `app.check_withdrawn_facility_accounts()`, `app.erase_lapsed_ward_logins()` and `app.prune_ended_auth_sessions()` read `EXECUTE: none`, and `public.rls_auto_enable()` reads `ok` (hosted-only). B: `1`, then exactly the five jobs -- the three retention jobs at `37 2 * * *`, `17 2 * * *` and `27 2 * * *`, and 017's two -- all `postgres`, all active.

### 025 and 026's apply — the facility-level login; two readings around the same six fences (R-2026-09-27-144 DT l)

**Run on 2026-09-28** by the founder from the deploy checkout at `cd05de1` (#93's merge),
first in DT's hosted runs, and the Worker redeployed after it (below). Each reading is
the founder's, relayed by Cowork (R-2026-09-28-149 DY-1). The readings are in the
checkbox at the end of this step. Claude Code ran nothing hosted.
*Restated 2026-09-28 (R-2026-09-28-149): until then this read "Not yet run."*

**What 025 and 026 change** (their headers say why). 025 adds the value
`FACILITY_REPORTER` to `app.app_role` and nothing else: PostgreSQL refuses to use an enum
value in the transaction that added it, and the runner applies each file in its own
transaction. **It is the one irreversible step in this sprint: PostgreSQL cannot drop
an enum value.** 026 then:
- widens the two scope CHECKs;
- allows one active reporting login per facility;
- adds the trigger that keeps a facility to one reporting model, `REPORTING_MODEL_CONFLICT`;
- lets the reporter publish, as source `WARD`, for any ward at its own facility;
- gives explicit branches to `app.provision_begin`;
- adds the reporter's arm to the erasure CHECK;
- adds the reporting model and `retention_alert` to the operator's register;
- adds a form CHECK on the contact email;
- adds the operator-only `app.facility.hefamaa_reg_no`, with its writer
  `public.operator_record_registration`;
- renames `public.my_facility_wards()` to `public.my_reporting_wards()`, which carries
  `can_publish` (R-2026-09-27-145 DU-1).

Neither file writes a public row, and the -45 gate is unaffected: neither creates a
facility or a ward_account row.

**If 026 refuses after 025 has committed,** 025's value stays, unused, and nothing else
changed. Correct what the refusal names, then run the apply again: the runner skips 025
and applies 026 alone. **On that re-run, three readings differ from a first run, and
only these three** (R-2026-09-27-146 DV-2):
- fence A's third reading is `1`, not `0` (below);
- fence 1's dry run shows `025_facility_reporter_role.sql` as `already applied` and
  exactly one `WOULD APPLY` line, naming `026_facility_reporter_and_checks.sql`, and its
  last line's pending count agrees with that one line. Stated as files, not a count, as
  step 5 states its own expectation;
- fence 3's apply applies that one file and says one was applied this run.

Every other reading is as for a first run, and anything else stops.

**The window (R-2026-09-27-145 DU-4 a):** from this apply until the ward console is
redeployed from a commit containing 026, the deployed console calls
`my_facility_wards`, which no longer exists. Hosted has no ward or facility login, and
12.4 step 5 provisions none until that redeploy reads back.

**A. The before-reading.** It only reads. **It must read, in this order:** `0`; `0`; `0`.
**On a re-run after 026 was refused** (above), it must read `0`; `0`; `1` instead: the
first two must still read `0`, and the third reads `1` because 025's value committed
(R-2026-09-27-146 DV-2).
- The first line counts the `app.ward_account` and `app.invite` rows that fit no arm of
  026's scope CHECKs. It compares roles as text, because the value does not exist yet.
- The second counts contact emails that 026's form CHECK would refuse. It is written
  `not (email ~ …)`, never with `!~`: zsh rewrites a pasted `!` (R-2026-09-28-148 DX-1).
- The third counts `FACILITY_REPORTER` labels on `app.app_role`, which does not exist
  before 025.
- 026 refuses by name on the first two (`SCOPE_CHECK_VIOLATIONS`,
  `CONTACT_EMAIL_MALFORMED`). This reading shows them before anything is applied.
- **Any other reading, first run or re-run: stop and report, and do not apply.** A
  third reading of `1` on a first run means 025 is already applied: stop.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select (select count(*) from app.ward_account a where not ((a.role::text = 'WARD_STAFF' and a.facility_id is not null and a.ward_category is not null) or (a.role::text in ('FACILITY_ADMIN', 'FACILITY_REPORTER') and a.facility_id is not null and a.ward_category is null) or (a.role::text = 'PLATFORM_ADMIN' and a.facility_id is null and a.ward_category is null))) + (select count(*) from app.invite i where not ((i.role::text = 'WARD_STAFF' and i.facility_id is not null and i.ward_category is not null) or (i.role::text in ('FACILITY_ADMIN', 'FACILITY_REPORTER') and i.facility_id is not null and i.ward_category is null) or (i.role::text = 'PLATFORM_ADMIN' and i.facility_id is null and i.ward_category is null)))"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select count(*) from app.facility_contact where email is not null and not (email ~ '^[^@[:space:]]+@[^@[:space:]]+$')"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select count(*) from pg_enum where enumtypid = 'app.app_role'::regtype and enumlabel = 'FACILITY_REPORTER'"
unset DATABASE_URL
```

**Then run the six fences of "020's apply" above, in the same order, with these
expectations for 025 and 026.** Only what each must read changes:

1. **The dry run:** exactly two `WOULD APPLY` lines, naming
   `025_facility_reporter_role.sql` and then `026_facility_reporter_and_checks.sql`, and
   the count the list at the top of this step states. Anything else: stop and report.
   *Restated 2026-09-28 (R-2026-09-28-149 DY-1): run, and kept as written.* The list
   at the top of this step now states the state after this apply; when this fence ran
   it stated two pending, which is what the fence read (the dated 2026-09-28 run below).
2. **The before-reading:** as for 020. Keep the `FINGERPRINT` line.
3. **The apply:** as for 020. It applies the two files in order, each in its own
   transaction, and ends by saying two were applied this run. A refusal from 026's
   pre-checks, `SCOPE_CHECK_VIOLATIONS` or `CONTACT_EMAIL_MALFORMED`, names its count:
   stop and report. Fence A should have shown it first.
4. **The after-reading:** as for 020. `PASS (VACUOUS FOR B1)` is expected while hosted
   lists no facility. Neither file changes what a projection writes, and
   `hefamaa_reg_no` is never projected.
5. **The second dry run:** twenty-six `already applied` lines, naming
   `001_app_schema_and_migration_ledger.sql` through
   `026_facility_reporter_and_checks.sql`, no `WOULD APPLY` line, and the same last line
   as 020's fence 5, saying nothing is pending. Anything else: stop and report.
6. **Who can execute what:** as for 020, run after the apply. Three lines are new:
   - `app.enforce_one_reporting_source() EXECUTE: none`;
   - `public.my_reporting_wards() EXECUTE: authenticated`;
   - `public.operator_record_registration(text, integer, text) EXECUTE: authenticated`.

   `public.my_facility_wards()` is no longer listed: 026 drops it, and
   `packages/fixtures/function-grants.json` no longer names it. Every other line reads as
   before, and `public.rls_auto_enable()` reads `ok` under `(hosted-only)`. Anything
   else: stop and report.

**B. The after-reading.** **It must read `1`, and then `t|t|t`.**
- `1` is the one `FACILITY_REPORTER` label.
- The three `t`s say that the one-source trigger exists, that `my_facility_wards()` is
  gone, and that `my_reporting_wards()` is there.
- **Anything else: stop and report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select count(*) from pg_enum where enumtypid = 'app.app_role'::regtype and enumlabel = 'FACILITY_REPORTER'"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select exists (select 1 from pg_trigger where tgname = 'trg_ward_account_one_reporting_source'), to_regprocedure('public.my_facility_wards()') is null, to_regprocedure('public.my_reporting_wards()') is not null"
unset DATABASE_URL
```

**Then the Worker.** 026 renames the ward console's read and adds the HEFAMAA write, so
the allow-list changed with it:
- `/rest/v1/rpc/my_reporting_wards` replaces `/rest/v1/rpc/my_facility_wards`;
- `/rest/v1/rpc/operator_record_registration` is new.

From the same deploy checkout, redeploy the Worker and read it back, by sections 1 and 2
of `docs/runbook-cloudflare-worker-proxy.md`. The read-back must read `PASS`, including:
- probe 1, now on `my_reporting_wards`;
- probe 1b, on `operator_record_registration`.

Probe 4 is Cowork's, as always.

**Neither down migration is applied here on anyone's own authority.** 026's refuses
while data depends on it (`REPORTER_ROWS_EXIST`, `REPORTER_ERASURES_EXIST`,
`HEFAMAA_NUMBERS_RECORDED`). 025's removes nothing: PostgreSQL cannot drop the value.

**Afterwards:** the frozen boundary is recorded with `26`, in the change that records
this apply. On 2026-09-28 it was (R-2026-09-28-149).

- [x] On 2026-09-28, 025 and 026 applied, and the Worker redeployed and read back, from the deploy checkout at `cd05de15d248ad9462e98d96ac247f5f9beb3f55` (#93's merge, `git status` clean). The readings are the founder's, relayed by Cowork (R-2026-09-28-149 DY-1). A: `0` (scope rows); the email reading refused under zsh history expansion (R-2026-09-28-148 DX), and re-run in the `not (email ~ …)` form read `0`; `0` (`FACILITY_REPORTER` labels). The first attempt at fence 2 failed before reading anything: psql reached the local socket, because the pasted `read -rs` swallowed a line. It is not a reading; the re-run is. Fence 1: twenty-four `already applied` (001 to 024), `WOULD APPLY` `025_facility_reporter_role.sql` then `026_facility_reporter_and_checks.sql`, "2 migration(s) pending." Fence 2: `FINGERPRINT beds.json=0/0:543f06c0b0c4,facility_public=0:d41d8cd98f00,ward_public=0:d41d8cd98f00,lga_rollup=0:d41d8cd98f00`, `RECORDED`. Fence 3: 001 to 024 skipped; 025 applied (`ALTER TYPE`, `INSERT 0 1`, `INSERT 0 0`); 026 applied, with three expected DROP-IF-EXISTS NOTICEs (`trg_ward_account_one_reporting_source`, `facility_contact_email_form`, `facility_hefamaa_reg_no_form`); "Migrations complete (2 applied this run)." Fence 4: all four parts `ok` against the fingerprint, "PASS (VACUOUS FOR B1)". Fence 5: twenty-six `already applied` (001 to 026), no `WOULD APPLY` line, "0 migration(s) pending." Fence 6: PASS; `app.enforce_one_reporting_source()` reads `EXECUTE: none`, `public.my_reporting_wards()` and `public.operator_record_registration(text, integer, text)` read `EXECUTE: authenticated`, `my_facility_wards` is absent, and `public.rls_auto_enable()` reads `ok` (hosted-only). B: `1`, then `t|t|t`. The Worker: `deploy_worker.sh supabase-proxy`, Current Version ID `7d07e831-c2a8-4d84-8edb-dd731f16793e`, the stamp naming `cd05de1` on attempt 1 of 12; `readback_worker.sh https://api.openbed.ng` read PASS: probe 1 (`my_reporting_wards`) 401, `klrlpxysjsjpdkeqdhvl`, forwarded; probe 1b (`operator_record_registration`) the same; probe 2 GET 200 and HEAD 405, both forwarded; probe 3 404, refused with the proxy's body; the stamp `cd05de1`, dirty false, HEAD 200. Probe 4, Cowork's reading through the Cloudflare connector: the deployed `supabase-proxy` is the tracked handler with `supabase-proxy/allow-list.json` at `cd05de1`, entry for entry (forward: 13 POST, 1 GET, 13 OPTIONS; 2 `direct_origin_exceptions`; 1 `refusal_probes`), and its bundled `version.json` reads commit `cd05de1`, dirty false. PASS.

### 027's apply — the scheduler's status; the first service_role grant (R-2026-09-29-173 EW-1)

**Run on 2026-09-30** by the founder from the deploy checkout at `89c74b0`
(#107's merge), before the public dashboard was redeployed from that merge: `/api/health`
calls the function this creates, and answers 503 with `probe_failed` until it exists.
Each fence was read back by Cowork before the next (R-2026-09-30-175 EY-1). The readings
are in the checkbox at the end of this step. Claude Code ran nothing hosted.
*Restated 2026-09-30 (R-2026-09-30-175): until then this read "Not yet run."*

**What 027 changes** (its header says why). Two functions and nothing else:
`app.scheduler_status()`, owner-only, and `public.health_probe()`, executable by
`service_role` alone. It adds no table, column, job or data, and changes no public row.
It is the repository's first `service_role` grant on a function, and decision 3 was
faced for it in the record (R-2026-09-29-173): the function is read-only and triggers
nothing.

**Run the six fences of "020's apply" above, in the same order, with these
expectations for 027.** Only what each must read changes:

1. **The dry run:** exactly one `WOULD APPLY` line, naming
   `027_scheduler_status.sql`, and the count the list at the top of this step states.
   Anything else: stop and report.
2. **The before-reading:** as for 020. Keep the `FINGERPRINT` line.
3. **The apply:** as for 020. It applies the one file, and ends by saying one was applied
   this run.
4. **The after-reading:** as for 020. `PASS (VACUOUS FOR B1)` is expected while hosted
   lists no facility: 027 writes no row and changes no projection.
5. **The second dry run:** twenty-seven `already applied` lines, naming
   `001_app_schema_and_migration_ledger.sql` through `027_scheduler_status.sql`, no
   `WOULD APPLY` line, and the same last line as 020's fence 5, saying nothing is
   pending. Anything else: stop and report.
6. **Who can execute what:** as for 020, run after the apply. Two lines are new:
   - `app.scheduler_status() EXECUTE: none`;
   - `public.health_probe() EXECUTE: service_role`.

   Every other line reads as before, and `public.rls_auto_enable()` reads `ok` under
   `(hosted-only)`. This read-back runs BEFORE the boundary is frozen. Anything else:
   stop and report.

**Then read the probe itself, as `service_role`.** It must show the five `openbed_` jobs,
the snapshot job active, and a finished run of the snapshot job in the last two minutes.
Anything else: stop and report. This is the first hosted reading of the claim that a
definer owned by the migration role can read `cron.job_run_details`; until it is read,
that claim is asserted locally only, and no test here can assert it.

**The down migration is not applied here on anyone's own authority.** It removes both
functions and changes no data.

**Afterwards:** the frozen boundary is recorded with `27`, in the change that records this
apply. On 2026-09-30 it was (R-2026-09-30-175).

- [x] On 2026-09-30, 027 applied, the probe read as `service_role`, and the public dashboard redeployed and read back, from the deploy checkout at `89c74b0d744a05f9a42304d8e982b4c866abd7fc` (#107's merge). The readings are the founder's, relayed by Cowork (R-2026-09-30-175 EY-1). Fence 1: twenty-six `already applied` (001 to 026), `WOULD APPLY` `027_scheduler_status.sql`, one pending. Fence 2: `FINGERPRINT beds.json=0/0:543f06c0b0c4,facility_public=0:d41d8cd98f00,ward_public=0:d41d8cd98f00,lga_rollup=0:d41d8cd98f00`, `RECORDED`. Fence 3: 027 applied (`CREATE FUNCTION`, `DO`, `CREATE FUNCTION`, `DO`, `INSERT 0 1`, `INSERT 0 0`); "1 applied this run". Fence 4: all four parts `ok`, "PASS (VACUOUS FOR B1)". Fence 5: twenty-seven `already applied` (001 to 027), "0 migration(s) pending." Fence 6: PASS, every function `ok`; `app.scheduler_status() EXECUTE: none`; `public.health_probe() EXECUTE: service_role`. The default ACL for functions (R-2026-09-30-174 EX-4): nine rows, every one per-schema, none with `defaclnamespace` 0, so no role holds a global default; `postgres`'s row in public reads `{postgres=X/postgres}`, as locally; named grants to anon, authenticated and service_role appear only in `supabase_admin`'s rows (public, graphql_public, graphql) and `postgres`'s row in storage. The probe as `service_role`: five `openbed_` jobs, all active, every last status `succeeded`; the snapshot job's last finished run `13:36:00Z`; `server_now` `13:36:18Z`; `generated_at` `13:36:00Z`. This is the first hosted proof that the definer owned by the migration role reads `cron.job_run_details`. The public dashboard redeployed as `e6711029` at `89c74b0` by `bash scripts/deploy_pages.sh --branch main public-dashboard`; `readback_pages.sh` PASS on every line, and `/api/health` GET and HEAD read 200 `openbed-ok` on both hosts. The founder's monitor (UptimeRobot free, keyword `openbed-ok` on `/api/health`, alerting when the keyword is absent, every 5 minutes, email and phone push) was created 2026-09-30 and reads green.

### 028's apply — the operator's read of the scheduler's status (R-2026-09-30-175 EY-2)

**Run on 2026-09-30** by the founder from the deploy checkout at
`7b71b28d66267b61aac8b498030a0687b208080c` (#108's merge), BEFORE the Worker and the
admin app were redeployed from that merge: the admin app's System status section calls
the function this creates, and until it exists that section shows the server's "function
is missing" sentence inside itself while the register loads as before. Each fence was
read back by Cowork before the next (R-2026-09-30-177 FA-5 b). The readings are in the
checkbox at the end of this step. Claude Code ran nothing hosted.
*Restated 2026-10-01 (R-2026-09-30-177 FA-5 b): until then this read "Not yet run. The
founder runs it after the pull request that adds 028 merges, and BEFORE the Worker and
the admin app are redeployed from that merge: the admin app's System status section calls
the function this creates, and until it exists that section shows the server's "function
is missing" sentence inside itself while the register loads as before. Claude Code runs
nothing hosted."*

**What 028 changes** (its header says why). One function and nothing else:
`public.operator_scheduler_status()`, which calls `app.assert_operator()` and then
returns what `app.scheduler_status()` returns. It is executable by `authenticated`
alone. It adds no table, column, job or data, and it adds no `service_role` grant:
`public.health_probe()` stays the only function that role may execute.

**Run the six fences of "020's apply" above, in the same order, with these
expectations for 028.** Only what each must read changes:

1. **The dry run:** exactly one `WOULD APPLY` line, naming
   `028_operator_scheduler_status.sql`, and the count the list at the top of this step
   states. Anything else: stop and report.
2. **The before-reading:** as for 020. Keep the `FINGERPRINT` line.
3. **The apply:** as for 020. It applies the one file, and ends by saying one was applied
   this run.
4. **The after-reading:** as for 020. `PASS (VACUOUS FOR B1)` is expected while hosted
   lists no facility: 028 writes no row and changes no projection.
5. **The second dry run:** twenty-eight `already applied` lines, naming
   `001_app_schema_and_migration_ledger.sql` through `028_operator_scheduler_status.sql`,
   no `WOULD APPLY` line, and the same last line as 020's fence 5, saying nothing is
   pending. Anything else: stop and report.
6. **Who can execute what:** as for 020, run after the apply. One line is new:
   `public.operator_scheduler_status() EXECUTE: authenticated`. Every other line reads as
   before, and `public.rls_auto_enable()` reads `ok` under `(hosted-only)`. This read-back
   runs BEFORE the boundary is frozen. Anything else: stop and report.

**Then read it as the operator.** A psql session cannot: the function reads the caller's
identity from `auth.uid()`, which a psql session does not carry. The reading is the admin
app's System status, in a browser, signed in as the operator, after the admin redeploy.
It must show the five `openbed_` jobs, all five reading Running, and no caution line in
the section.

**The down migration is not applied here on anyone's own authority.** It removes the one
function and changes no data.

**Afterwards:** the frozen boundary is recorded with `28`, in the change that records this
apply. On 2026-10-01 it was (R-2026-09-30-177), with 028's sha256 as at `7b71b28`.

- [x] On 2026-09-30, 028 applied; the Worker redeployed and the admin app redeployed from the same checkout; and the operator's read of System status taken, from the deploy checkout at `7b71b28d66267b61aac8b498030a0687b208080c` (#108's merge). The readings are the founder's, relayed by Cowork (R-2026-09-30-177 FA-5 b), who read each fence before the next. Fence 1: twenty-seven `already applied` (001 to 027), `WOULD APPLY` `028_operator_scheduler_status.sql`, one pending. Fence 2: `FINGERPRINT beds.json=0/0:543f06c0b0c4,facility_public=0:d41d8cd98f00,ward_public=0:d41d8cd98f00,lga_rollup=0:d41d8cd98f00`, `RECORDED`, identical to 027's. Fence 3: 028 applied (`CREATE FUNCTION`, `DO`, `INSERT 0 1`, `INSERT 0 0`); "1 applied this run". The `INSERT 0 0` is `run_migrations.sh`'s own ledger insert finding the row the file's `INSERT 0 1` had already written, as at 027: the expectation omitted that line, and the reading was right. Fence 4: all four parts `ok`, "PASS (VACUOUS FOR B1)". Fence 5: twenty-eight `already applied` (001 to 028), no `WOULD APPLY`, "0 migration(s) pending." Fence 6: thirty-seven lines, every one `ok`, including the new `public.operator_scheduler_status() EXECUTE: authenticated`; `public.health_probe()` is still the only `service_role` line apart from Supabase's own `graphql_public.graphql`. The Worker: `deploy_worker.sh supabase-proxy` at `7b71b28`, Current Version ID `ea15d63e-52a7-4dc5-89fb-67918591c5ad`; `readback_worker.sh` read PASS on probes 1 to 3 and the stamp; probe 4, read by Cowork through the Cloudflare connector, PASS, the bundled allow-list equal to the file entry for entry (forward 29: 14 `POST`, 1 `GET`, 14 `OPTIONS`; 3 direct-origin exceptions; 1 refusal probe), stamp `7b71b28`, dirty false. The admin app: `deploy_pages.sh --branch main admin`, deployed as `3151a953`, `readback_admin.sh` read PASS. The operator's read of System status (the founder's browser, a fresh private window, through Access and the sign-in link, read by Cowork from the founder's screenshots): no caution line; both ages "less than a minute ago"; five jobs, each "Running — last run succeeded"; no console error. This is the first hosted proof that `public.operator_scheduler_status()` answers the operator through the Worker.

### 029's apply — the approved reporting model (R-2026-09-30-201 GA)

**Run on 2026-10-06** by the founder from `~/Desktop/OpenBed-NG` at
`55fa3bc4d844136994415e60ac11f00e549c9abc` (#122's merge), BEFORE the Worker and the
admin app were redeployed from that merge: the admin app's register requires three keys
that 029 adds, and an admin app redeployed before the apply shows every facility as
"could not be read". Each fence was read back by Cowork before the next
(R-2026-09-30-203 GC). The readings are in the checkbox at the end of this step. Claude
Code ran nothing hosted.
*Restated 2026-10-06 (R-2026-09-30-203 GC): until then this read "Not yet run. The
founder runs it after the pull request that adds 029 merges, and BEFORE the Worker and
the admin app are redeployed from that merge. The admin app's register now requires three
keys that 029 adds, and an admin app redeployed before the apply shows every facility as
"could not be read". Claude Code runs nothing hosted."*

**What 029 changes** (its header says why). The enum `app.reporting_model`; the table
`app.facility_reporting_approval`, append-only, with its two triggers; one operator
function, `public.operator_record_reporting_approval(text, text, date, text)`, executable
by `authenticated` alone; `app.provision_begin` with one gate added to each reporting
branch; and `public.operator_register()` with three keys added to each facility. **It
inserts no row and backfills nothing.** Two consequences, stated so they are not found by
surprise:
- **From the apply, `app.provision_begin` refuses any reporting login at a facility with
  no approval recorded**, and any login that contradicts the latest one
  (`REPORTING_MODEL_NOT_APPROVED`). A login that is already active is untouched, and a
  re-run for it still reads `complete`.
- **If facility one already has a reporting login on hosted, its approval is not there.**
  Its register line reads "Logins are active. No approved reporting model is on file."
  until the operator records it, in the admin app, from the signed Schedule 1 (12.4 step
  3a), and the line then reads "Logins match the approved model". A new login at a
  facility with no approval is refused until then.

**Run the six fences of "020's apply" above, in the same order, with these
expectations for 029.** Only what each must read changes:

1. **The dry run:** exactly one `WOULD APPLY` line, naming
   `029_facility_reporting_approval.sql`, and the count the list at the top of this step
   states. Anything else: stop and report.
2. **The before-reading:** as for 020. Keep the `FINGERPRINT` line.
3. **The apply:** as for 020. It applies the one file, and ends by saying one was applied
   this run.
4. **The after-reading:** as for 020. `PASS (VACUOUS FOR B1)` is expected while hosted
   lists no facility: 029 writes no public row and changes no projection.
5. **The second dry run:** twenty-nine `already applied` lines, naming
   `001_app_schema_and_migration_ledger.sql` through `029_facility_reporting_approval.sql`,
   no `WOULD APPLY` line, and the same last line as 020's fence 5, saying nothing is
   pending. Anything else: stop and report.
6. **Who can execute what:** as for 020, run after the apply. One line is new:
   `public.operator_record_reporting_approval(text, text, date, text) EXECUTE: authenticated`.
   `app.provision_begin(uuid, text, text)` still reads `EXECUTE: none`. Every other line
   reads as before, and `public.rls_auto_enable()` reads `ok` under `(hosted-only)`. This
   read-back runs BEFORE the boundary is frozen. Anything else: stop and report.

**Then two readings of what 029 created.** They only read. **They must read `t|2`, and
then `0`.** `t` is the table, `2` the number of its triggers that are ENABLE ALWAYS, and
`0` the number of approvals, because 029 inserts none (after 12.4 step 3a the last reads
the number of approvals recorded). **Anything else: stop and report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select to_regclass('app.facility_reporting_approval') is not null, (select count(*) from pg_trigger where tgrelid = 'app.facility_reporting_approval'::regclass and tgenabled = 'A' and not tgisinternal)"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select count(*) from app.facility_reporting_approval"
unset DATABASE_URL
```

**Then read it as the operator.** A psql session cannot: the register reads the caller's
identity from `auth.uid()`, which a psql session does not carry. The reading is the admin
app, in a browser, signed in as the operator, after the admin redeploy. A facility with
no approval and no login must read "No approved reporting model is on file yet.", and a
facility's detail view must show a "Reporting approval" section with its form.

**The Worker and the admin app are redeployed after the apply**, each with its read-back:
the Worker's allow-list gained `operator_record_reporting_approval` and its preflight, and
the admin app's register now requires 029's keys.

**The down migration is not applied here on anyone's own authority.** It refuses while any
approval exists (`REPORTING_APPROVALS_RECORDED`); otherwise it removes the operator
function, restores 026's two bodies, and drops the table and the enum.

**Afterwards:** the frozen boundary is recorded with `29`, in the change that records this
apply. On 2026-10-06 it was (R-2026-09-30-203), with 029's sha256 as at `55fa3bc`.

- [x] On 2026-10-06, 029 applied; the Worker redeployed and the admin app redeployed, each from a checkout at `55fa3bc4d844136994415e60ac11f00e549c9abc` (#122's merge). The readings are the founder's, relayed by Cowork (R-2026-09-30-203 GC), who read each fence before the next. Fence 1: twenty-eight `already applied` (001 to 028), `WOULD APPLY` `029_facility_reporting_approval.sql`, "1 migration(s) pending." Fence 2: `FINGERPRINT beds.json=0/0:543f06c0b0c4,facility_public=0:d41d8cd98f00,ward_public=0:d41d8cd98f00,lga_rollup=0:d41d8cd98f00`, `RECORDED`. Fence 3: 029 applied, no error, "Migrations complete (1 applied this run)." Fence 4: all four parts `ok`, "PASS (VACUOUS FOR B1)": nothing public before or after. Fence 5: the founder pasted the tail only, which reads `already applied : 029_facility_reporting_approval.sql` and "0 migration(s) pending."; the zero count excludes any `WOULD APPLY` line, and the twenty-nine `already applied` lines above it were not pasted, so they are not claimed as read. Fence 6: every line `ok`, including `public.operator_record_reporting_approval(text, text, date, text) EXECUTE: authenticated`; `app.provision_begin(uuid, text, text)` reads `EXECUTE: none`; `public.rls_auto_enable()` reads `ok` under `(hosted-only)`; no line count was reported. The two readings of what 029 created: `t|2`, then `0`. The Worker: `deploy_worker.sh` at `55fa3bc`, the stamp naming `55fa3bc` on attempt 1, Current Version ID `b80826e7-9392-40ff-88da-f17d2f2f1c87`, with `LIMIT_OTP`, `LIMIT_VERIFY` and `LIMIT_REFRESH` bound; `readback_worker.sh` read PASS on probes 1, 1b, 2, 3, 5, 5b, 6, 7 (a 303 to the admin origin), 8 and the stamp. **Probe 4, the bundled allow-list equal to the file, was run by Cowork on 2026-10-07 through the Cloudflare connector: PASS.** The deployed `supabase-proxy`'s allow-list equals `supabase-proxy/allow-list.json` at `55fa3bc`, entry for entry and in order (forward: 32, which is 15 POST, 2 GET and 15 OPTIONS; 2 `direct_origin_exceptions`; 3 `refusal_probes`), including `operator_record_reporting_approval` and its preflight, and its bundled `version.json` reads `55fa3bc`, dirty false. That is Cowork's reading, relayed to me; I ran nothing hosted. What I read myself on 2026-10-07: at `55fa3bc` the file holds forward 32 (15 POST, 2 GET, 15 OPTIONS), 2 `direct_origin_exceptions` and 3 `refusal_probes`, the approval call and its preflight at forward entries 15 and 32; and `git diff` from `55fa3bc` to `main` over that file is empty, as it is over the whole `supabase-proxy` directory. The file on `main` is byte-identical, so no redeploy is owed (R-2026-09-30-211 GK). *Restated 2026-10-07 (R-2026-09-30-211 GK). Until then this read: "**Probe 4, the bundled allow-list equal to the file, was NOT RUN: Cowork's Cloudflare connector was unavailable that session. It is OWED, and so the new allow-list entries are not yet confirmed in the deployed bundle by that probe.**"* The admin app: `deploy_pages.sh` at `55fa3bc`, deployed as `10698d15`; `readback_admin.sh` read PASS (all six host/path pairs 302 to Access; commit `55fa3bc`, dirty false; a live call 200, a dead key 401, the operator call forwarded). The operator's read in the founder's browser (a private window, signed in as the operator): no console error; the register loads with System status and "No facility exists yet." **The "Reporting approval" section and the "No approved reporting model is on file yet." line were NOT SEEN on hosted: no facility exists there. First sight is at facility one, 12.4 step 3a.** The hosted `npm` install reported the known three high advisories (`sharp`, through `wrangler` and `miniflare`); none was acted on here.

### 030's apply — the truncate guard on 010's two tables (R-2026-09-30-205 GE)

**Run on 2026-10-07** by the founder from the deploy checkout at
`e364cc100cc17beb9a24ebca3e3587e60bfcdba6` (#124's merge). Unlike 028's and 029's,
**no Worker or admin-app redeploy was needed, and none was done**: 030 creates no
function, changes no grant and no column, and inserts no row, so nothing the Worker's
allow-list or the admin app's register reads has moved. Each fence was read back by Cowork
before the next (R-2026-09-30-208 GH). The readings are in the checkbox at the end of this
step. Claude Code ran nothing hosted.
*Restated 2026-10-07 (R-2026-09-30-208 GH): until then this read "Not yet run. The founder
runs it after the pull request that adds 030 merges. Unlike 028's and 029's, no Worker or
admin-app redeploy is needed, before or after: 030 creates no function, changes no grant
and no column, and inserts no row, so nothing the Worker's allow-list or the admin app's
register reads has moved. Claude Code runs nothing hosted."*

**What 030 changes** (its header says why). Two triggers and nothing else: a
statement-level `BEFORE TRUNCATE` trigger on `app.audit_log` and one on
`app.ward_status_event`, each calling `app.raise_append_only()` and each `ENABLE ALWAYS`.
010's row-level triggers stop `UPDATE` and `DELETE`, and its revoke removes `TRUNCATE` from
the client roles, but a revoke does not bind the table's owner and a row trigger is never
fired by `TRUNCATE`: until this apply the owner can empty either table in one statement,
and nothing raises. After it the owner is refused with `APPEND_ONLY_VIOLATION`, naming the
table. A client role is refused earlier, by the privilege check (`42501`), as before. No
data moves, and no behaviour a client can reach changes.

**Run the six fences of "020's apply" above, in the same order, with these
expectations for 030.** Only what each must read changes:

1. **The dry run:** exactly one `WOULD APPLY` line, naming
   `030_truncate_guard_audit_tables.sql`, and the count the list at the top of this step
   states. Anything else: stop and report.
2. **The before-reading:** as for 020. Keep the `FINGERPRINT` line.
3. **The apply:** as for 020. It applies the one file, and ends by saying one was applied
   this run.
4. **The after-reading:** as for 020. `PASS (VACUOUS FOR B1)` is expected while hosted
   lists no facility: 030 writes no public row and changes no projection.
5. **The second dry run:** thirty `already applied` lines, naming
   `001_app_schema_and_migration_ledger.sql` through `030_truncate_guard_audit_tables.sql`,
   no `WOULD APPLY` line, and the same last line as 020's fence 5, saying nothing is
   pending. Anything else: stop and report.
6. **Who can execute what:** as for 020, run after the apply. **Every line reads exactly
   as it did after 029's apply:** 030 adds no function and changes no grant, so a new or
   changed line is a stop. `public.rls_auto_enable()` reads `ok` under `(hosted-only)`.
   This read-back runs BEFORE the boundary is frozen. Anything else: stop and report.

**Then one reading of what 030 created.** It only reads. **It must print two lines,
`app.audit_log|2` and then `app.ward_status_event|2`.** Each `2` is the number of that
table's triggers that are `ENABLE ALWAYS`: 010's row-level trigger, which was there before,
and 030's truncate trigger. **Anything else: stop and report.** A `1` on a table means 030's
trigger is missing or merely enabled; a line absent means the table has none.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select tgrelid::regclass::text, count(*) from pg_trigger where tgrelid in ('app.audit_log'::regclass, 'app.ward_status_event'::regclass) and tgenabled = 'A' and not tgisinternal group by 1 order by 1"
unset DATABASE_URL
```

**No probe of the refusal itself is run on hosted.** Proving it there would mean running a
`TRUNCATE` against the real safety record, and the trigger is what makes that refused; the
refusal is proved on the local stack by `tests/db/append_only_enforcement.test.ts`, and the
hosted reading above is the trigger's presence and its `ENABLE ALWAYS` state.

**The down migration is not applied here on anyone's own authority.** It drops the two
triggers and nothing else, and doing so lets the owner truncate the safety record again.

**Afterwards:** the frozen boundary is recorded with `30`, in the change that records this
apply. On 2026-10-07 it was (R-2026-09-30-208), with 030's sha256 as at `e364cc1`.

- [x] On 2026-10-07, 030 applied, from the founder's deploy checkout at `e364cc100cc17beb9a24ebca3e3587e60bfcdba6` (#124's merge), clean, with `psql` 18.6; no redeploy was needed or done. The readings are the founder's, relayed by Cowork (R-2026-09-30-208 GH), who read each fence before the next. **Which readings were tail-only or verdict-only is stated here so that nothing is claimed read that was not.** Fence 1: the founder pasted the tail only, `WOULD APPLY : 030_truncate_guard_audit_tables.sql` and "1 migration(s) pending."; the count of one with that line excludes anything else pending, and the `already applied` lines above it were not pasted, so they are not claimed as read. Fence 2: `FINGERPRINT beds.json=0/0:543f06c0b0c4,facility_public=0:d41d8cd98f00,ward_public=0:d41d8cd98f00,lga_rollup=0:d41d8cd98f00`, `RECORDED`, the same string as 029's. Fence 3: "Applying 030_truncate_guard_audit_tables.sql...", `DO`, `DO`, `INSERT 0 1`, `INSERT 0 0`, "Migrations complete (1 applied this run)." No error; the `INSERT 0 0` is `run_migrations.sh`'s own ledger insert finding the row the file's `INSERT 0 1` had already written, as recorded at 027 and 028. Fence 4: the verdict line only, "PASS (VACUOUS FOR B1)", which is printed only when all four parts read ok; the four parts' own lines were not pasted. Fence 5: the founder pasted the tail only, "0 migration(s) pending."; the zero count excludes any `WOULD APPLY` line, and the thirty `already applied` lines above it were not pasted, so they are not claimed as read. Fence 6: the verdict line only, "PASS: every function ... exactly the roles" the fixture names, unchanged from 029's because 030 adds no function; no per-line reading and no line count was reported. The one reading of what 030 created: `app.audit_log|2`, then `app.ward_status_event|2`, as expected. No hosted `TRUNCATE` probe was run, by design (the section above says why).

### 031's apply — the facility's street address; the public dashboard goes FIRST (R-2026-09-30-214 GN)

**Run on 2026-10-08** by the founder, one step at a time, from the deploy checkout at
`0e287fc2173767645a68f8ab541a56f1e16feb9e` (#131's merge; `npm ci` read 0 vulnerabilities),
**in the order below, which is not the order of the migration number.** Each fence was read
by Cowork (R-2026-09-30-215 GN). The readings are in the checkboxes at the end of this
section. Claude Code ran nothing hosted and observed nothing hosted: every reading here is the
founder's, relayed by Cowork.
*Restated 2026-10-08 (R-2026-09-30-215 GN): until then this read "Not yet run. The founder
runs it after the pull request that adds 031 merges, and in the order below, which is not the
order of the migration number. Claude Code runs nothing hosted."*

**What 031 changes** (its header says why). A nullable `address` column on `app.facility`
and on `public.facility_public`, with a CHECK (1 to 200 characters, trimmed, no line break
anywhere); `app.project_facility()` copies it; `public.operator_register()` returns it;
`public.operator_create_facility` and `public.operator_edit_facility` are **replaced** (not
overloaded) by an eight- and a nine-argument function that both require it; and
`app.regenerate_snapshot()` writes the address into a NEW OPTIONAL envelope key,
`facility_extras`, leaving the facility and ward rows exactly as they were. The address is
public on purpose: it is shown on the facility's card. No row is written and nothing is
backfilled, so every existing facility keeps no address until the operator enters one.

**THE HOSTED ORDER, and the reason for each step.**

1. **(a) The public dashboard is deployed FIRST,** from the merge commit, and
   `scripts/readback_pages.sh` must read PASS. **Why first:** the Pages Function at the
   previous commit compares the snapshot's envelope as an exact set and answers `502` to
   a key it does not know, so a snapshot carrying `facility_extras` would put
   `/beds.json` into an outage for every visitor until the Function was redeployed.
   `tests/compliance/snapshot_compat_as_at_6866161.test.ts` runs that Function from git
   and asserts it refuses such a payload. The new Function and page accept a snapshot with
   the key and without it, so deploying first is safe while hosted is still at 030.
2. **(b) 031 is applied on hosted, step by step by the founder,** by the six fences below,
   each read by Cowork before the next.
3. **(c) The admin app is redeployed and `scripts/readback_admin.sh` must read PASS.**
   **Run (b) and (c) back to back, and make NO admin writes in between.** The admin app
   deployed at the previous commit calls the old seven- and eight-argument functions, and
   031 dropped them. In that window its Create and Save fail, **and the operator sees a
   readable refusal, never a quiet success:** PostgREST answers `PGRST202` (no such
   function), the page maps it to `FUNCTION_MISSING`, and shows *"This operator function is
   not on the server yet: a migration has not been applied."* **That sentence says the
   opposite of the truth in this window** (the migration HAS been applied; the page is the
   old one), which is why the rule is to make no write, not to rely on reading it.
   `tests/db/admin_calls_live.test.ts` sends the old shape to the live functions and reads
   the refusal. Reads (the register, the contact) are unaffected: `operator_register` keeps
   its signature, and the old page ignores the extra `address` key.
4. **(d) The facility's address is entered in the admin app,** in the facility's edit view
   ("Street address (shown publicly)"). For the first facility that is Iduna's.
   Creating a facility from now on requires it (12.4 step 2).

**Run the six fences of "020's apply" above, in the same order, with these
expectations for 031.** Only what each must read changes:

1. **The dry run:** exactly one `WOULD APPLY` line, naming `031_facility_address.sql`, and
   the count the list at the top of this step states. Anything else: stop and report.
2. **The before-reading:** as for 020. Keep the `FINGERPRINT` line.
3. **The apply:** as for 020. It applies the one file, and ends by saying one was applied
   this run.
4. **The after-reading:** as for 020. **It must read `PASS`** (or `PASS (VACUOUS FOR B1)`
   while hosted lists no facility): 031 writes no public row, and the reading is taken
   through the eight columns `facility_public` had at 030, so the new `address` column does
   not move a digest. `scripts/readback_public_output.sh` read `select *` until this
   change, which would have hashed every public facility differently across this apply and
   read STOP on a project that lists one. The `beds.json` part keeps only `facilities` and
   `wards`, so the new `facility_extras` key does not move it either. **A digest that
   moves is a stop.**
5. **The second dry run:** thirty-one `already applied` lines, naming
   `001_app_schema_and_migration_ledger.sql` through `031_facility_address.sql`, no `WOULD
   APPLY` line, and the same last line as 020's fence 5, saying nothing is pending.
   Anything else: stop and report.
6. **Who can execute what:** as for 020, run after the apply. **Two lines change, and no
   others:** `public.operator_create_facility(text, text, text, text, double precision,
   double precision, text, text)` and `public.operator_edit_facility(text, integer, text,
   text, text, double precision, double precision, text, text)` each read `EXECUTE:
   authenticated`, and the two old signatures are gone. Every other line reads exactly as
   after 030's apply. This read-back runs BEFORE the boundary is frozen. Anything else: stop
   and report.

**Then one reading of what 031 created.** It only reads. **It must print four lines:
`operator_create_facility|8`, `operator_edit_facility|9`, `app.facility` and
`public.facility_public`.** The first two are the argument counts of the only overload of
each function (a `7` or an `8` means the old function survived and the old admin can still
create a facility with no address); the last two are the tables that now carry `address`.
**Anything else: stop and report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select proname || '|' || pronargs from pg_proc where pronamespace = 'public'::regnamespace and proname in ('operator_create_facility', 'operator_edit_facility') order by proname"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select table_schema || '.' || table_name from information_schema.columns where column_name = 'address' and table_schema in ('app', 'public') order by 1"
unset DATABASE_URL
```

**The down migration is not applied here on anyone's own authority.** It drops the column
from both tables, and so discards every address entered; it recreates the seven- and
eight-argument functions, which the admin deployed at this commit cannot call.

**Afterwards:** the frozen boundary is recorded with `31`, in the change that records this
apply: it is, on 2026-10-08 (R-2026-09-30-215 GN).

- [x] On 2026-10-08, 031 applied, hosted order (a) to (d), from the founder's deploy checkout at `0e287fc2173767645a68f8ab541a56f1e16feb9e` (#131's merge). The readings are the founder's, relayed by Cowork (R-2026-09-30-215 GN), who read each fence before the next. **Which readings were tail-only or verdict-only is stated here so that nothing is claimed read that was not.** **(a)** The public dashboard, deployment `77d017ae`; `readback_pages.sh` read PASS on both hosts, with the stamp reading `0e287fc` and the page bundle `index-XrL_-ReK.js` on openbed.ng. **(b)** Fence 1: the founder pasted the tail only, `WOULD APPLY : 031_facility_address.sql` and "1 migration(s) pending."; the count of one with that line excludes anything else pending, and the `already applied` lines above it were not pasted, so they are not claimed as read. Fence 2: `FINGERPRINT beds.json=1/3:cff5b7d39bc7,facility_public=1:ab5561004c76,ward_public=3:657f2cc6f0d7,lga_rollup=0:d41d8cd98f00`: one facility, three wards, the first fingerprint taken against a LISTED facility. Fence 3: the founder pasted the tail only, "Migrations complete (1 applied this run)."; nothing above it is claimed read. **Fence 4: PASS, and a REAL comparison, the first this procedure has made against a listed facility**. It was reported as the verdict `PASS`; the four parts' own lines were not relayed to me. Cowork confirmed that no ward published between the two readings (the ward's `updated_at` unchanged), so `readback_public_output.sh`'s caveat, "valid only while no ward can publish", did not bite on this run; **it will not hold for an apply made while wards publish, and that needs a design of its own** (a TRIGGER row records it, below). Fence 5: the founder pasted the tail only, "0 migration(s) pending."; the zero count excludes any `WOULD APPLY` line, and the thirty-one `already applied` lines above it were not pasted, so they are not claimed as read. Fence 6: PASS, reported with `public.operator_create_facility` (the 8-argument signature) and `public.operator_edit_facility` (the 9-argument signature) each `EXECUTE: authenticated`, and the two old signatures absent; no per-line count was relayed. The one reading of what 031 created: `operator_create_facility|8`, `operator_edit_facility|9`, `app.facility`, `public.facility_public`, as expected. Cowork saw `/beds.json` carry `facility_extras` (an empty array) at 16:38Z, served 200 (Cowork's observation, relayed). **(c)** The admin app, deployment `321ba566`, run straight after (b) with no admin write between; `readback_admin.sh` read PASS, with the stamp reading `0e287fc` and the bundle `index-DRNhqP_c.js`. **(d)** Facility one's street address was entered in the admin app; Cowork saw it on openbed.ng at 20:43Z (Cowork's observation, relayed).

### 032's apply — the backup role (R-2026-09-30-221 GT, R-2026-09-30-223 GV)

**Run on 2026-12-27** by the founder, from a clean deploy checkout at
`d5732cd3bbb2c122d918978a6acd0b61320c2d97` (#140's merge). The readings are in the checkbox at
the end of this section. **It was not run the way the steps below are written:** on Cowork's
word the founder did not paste the eight steps by hand, and Cowork did not read between steps
4 and 8. No app and no Worker was redeployed. Claude Code ran nothing hosted and observed
nothing hosted: every reading here was relayed by Cowork (R-2026-09-30-225 GX).
*Restated 2026-12-27 (R-2026-09-30-225 GX): until then this read "Not yet run. The founder
runs it after the pull request that adds 032 merges, one step at a time, and Cowork reads each
result before the next. Every command is written out here, so nothing has to be fetched from
'020's apply'. No app and no Worker is redeployed, before or after. Claude Code runs nothing
hosted."*

**What 032 changes** (its header says why). It creates one role, `openbed_backup`, that can
read eight tables of `app` and three identity sequences and can do nothing else, and one
read policy for it on each of the two tables with row security. **The role cannot sign
in:** 032 sets no password. The founder sets one, and allows the login, later, when the
nightly job is ready. No table, function, row or public page changes, and wards can keep
reporting throughout.

**This was the first use on hosted of the public-output reading that allows for wards
reporting** (R-2026-09-30-221 GT, D), and it read `PASS` (R-2026-09-30-225 GX). Make no change in the admin app from ten minutes
before step 3 until step 5 has passed.

**1. Bring the deploy checkout to the merged commit.** Set `DEPLOY_TREE` to its path first.
It prints one commit id. **It must be the merge commit of the pull request that adds 032;
anything else: stop.** (Applying a migration needs no `npm ci`. The next DEPLOY does, in
full.)

```bash
git -C "${DEPLOY_TREE:?set DEPLOY_TREE to the deploy checkout first}" fetch origin && git -C "$DEPLOY_TREE" checkout --detach origin/main
cd "${DEPLOY_TREE:?set DEPLOY_TREE to the deploy checkout first}" && git rev-parse HEAD
```

**2. The dry run.** It changes nothing. **It must read:** thirty-one `already applied`
lines, one `WOULD APPLY` line naming `032_backup_role.sql`, and the count the list at the
top of this step states. **Anything else: stop and report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/run_migrations.sh --dry-run
unset DATABASE_URL
```

**3. The before-reading.** It changes nothing. **It must end `RECORDED:`.** Keep the whole
output: step 5 needs the command it prints on its last lines. `WAIT:` means wait as long as
it says and run this step again. **`STOP:` or `ERROR:`: do not apply; report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/readback_public_output.sh https://openbed.ng
unset DATABASE_URL
```

**4. The apply.** Only when 2 and 3 have both read as they must. It applies one file and
must end by saying one was applied this run. **Any error: stop and report.** The file runs
in one transaction, so an error leaves nothing half done. `BACKUP_ROLE_TOO_POWERFUL` means a
role of this name already existed with more power than it should have.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/run_migrations.sh
unset DATABASE_URL
```

**5. The after-reading.** Use the command that step 3 printed, with the fingerprint already
in it, in place of the second line below.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/readback_public_output.sh https://openbed.ng 'PASTE-THE-FINGERPRINT-HERE'
unset DATABASE_URL
```

- **`PASS:`** is what it must read. A `MOVED` line names a ward that reported in between;
  record it with the run.
- **`PASS (NO WARD COMPARED)` is NOT enough here** (R-2026-09-30-222 GU). It means every
  public ward reported between the two readings. **Send it to Cowork, who reads the ward
  rows on hosted, and run no further step until Cowork answers.**
- **`WAIT:`** is not a verdict: wait as it says and run this step again.
- **`STOP:`** Run nothing further, and paste the whole output back.

**6. The second dry run.** **It must read:** thirty-two `already applied` lines, 001 through
`032_backup_role.sql`, no `WOULD APPLY` line, and a last line saying nothing is pending.
**Anything else: stop and report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/run_migrations.sh --dry-run
unset DATABASE_URL
```

**7. Who can execute what.** **It must end `PASS:`,** and every line must read exactly as
after 031's apply: 032 adds no function and changes no grant on one. **Anything else: stop
and report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/readback_function_grants.sh
unset DATABASE_URL
```

**8. What the role is, and everything it can reach.** It only reads. **It must print these
fourteen lines and no others:**

```
openbed_backup login=false super=false inherit=false createrole=false createdb=false replication=false bypassrls=false limit=4 {default_transaction_read_only=on}
SELECT app.audit_log
SELECT app.audit_log_id_seq
SELECT app.facility
SELECT app.facility_agreement
SELECT app.facility_ops
SELECT app.facility_reporting_approval
SELECT app.facility_reporting_approval_id_seq
SELECT app.schema_migrations
SELECT app.ward_status
SELECT app.ward_status_event
SELECT app.ward_status_event_id_seq
facility_agreement openbed_backup_read PERMISSIVE SELECT {openbed_backup} true
facility_reporting_approval openbed_backup_read PERMISSIVE SELECT {openbed_backup} true
```

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select concat_ws(' ', rolname, 'login='||rolcanlogin, 'super='||rolsuper, 'inherit='||rolinherit, 'createrole='||rolcreaterole, 'createdb='||rolcreatedb, 'replication='||rolreplication, 'bypassrls='||rolbypassrls, 'limit='||rolconnlimit, rolconfig::text) from pg_roles where rolname = 'openbed_backup'"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select p || ' ' || n.nspname || '.' || c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace, unnest(array['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p where n.nspname not in ('pg_catalog','information_schema') and not (n.nspname ~ '^pg_(toast|temp)') and has_schema_privilege('openbed_backup', n.oid, 'USAGE') and case when c.relkind = 'S' then p in ('SELECT','UPDATE') and has_sequence_privilege('openbed_backup', c.oid, p) when c.relkind in ('r','p','v','m','f') then has_table_privilege('openbed_backup', c.oid, p) or (p in ('SELECT','INSERT','UPDATE') and has_any_column_privilege('openbed_backup', c.oid, p)) else false end order by 1"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select tablename || ' ' || policyname || ' ' || permissive || ' ' || cmd || ' ' || roles::text || ' ' || qual from pg_policies where schemaname = 'app' order by 1"
unset DATABASE_URL
```

**One line more or one line fewer: stop and report.** Hosted has schemas the local stack
does not. A line naming something outside `app` means Supabase lets every role read it; it
is not 032's doing, and it still needs a ruling before the role is given a login.

**Do NOT set a password or allow the login now.** That is a later founder step, after the
nightly job is reviewed. *On 2026-12-27, after the apply, the role had neither (R-2026-09-30-225 GX).*

**The down migration is not applied here on anyone's own authority.** It drops the role with
its login and its password, and so stops the backup.

**Afterwards, the same day:** the frozen boundary is recorded with `32`, in the pull request
that records this apply: it is, on 2026-12-27 (R-2026-09-30-225 GX). The nightly backup compares
the hosted ledger with that record, so an apply without its record fails that night's backup.

- [x] On 2026-12-27, 032 applied, by the founder, from a clean deploy checkout at `d5732cd3bbb2c122d918978a6acd0b61320c2d97` (#140's merge). Everything here is relayed by Cowork, who read the full log of both runs (R-2026-09-30-225 GX). **How it differed from the steps above:** Cowork wrote one script that runs these same commands and stops at the first unexpected result. It is not in this repository. It ran twice: "check" (steps 1 to 3, which change nothing), which Cowork read; then "apply" (steps 1 to 8). **So nobody read between steps 4 and 8: the script's own stops stood in for that.** **Step 2:** thirty-one `already applied` lines, one `WOULD APPLY` line naming `032_backup_role.sql`, and "1 migration(s) pending." **Step 3:** `RECORDED`, with beds.json `1/4:c32711760989`, facility_public `1:12660115781a`, lga_rollup `0:d41d8cd98f00` and newest event 86. **Step 4:** "Migrations complete (1 applied this run)."; the ledger row reads 2026-12-27 04:10:31 UTC. **Step 5:** `WAIT` once, because beds.json was older than the migration, then **`PASS`: all four ward rows compared, none `MOVED`. This was the first hosted use of the reading that allows for wards reporting.** No ward reported in between, so its `MOVED` case has still not been seen on hosted. **Step 6:** thirty-two `already applied` lines, no `WOULD APPLY` line, "0 migration(s) pending." **Step 7:** `PASS`, 38 functions, every line ok. **Step 8:** exactly the fourteen lines. **Cowork's own reading of hosted at 04:13 UTC:** 32 ledger rows, the last 032; the role has no login, is not a superuser, does not bypass row security, has a limit of 4 and the read-only default, and is a member of no role; it cannot select `app.facility_contact` and has no usage on schema `auth`; `app` holds exactly the two `openbed_backup_read` policies.

### 033's apply — the session limits (R-2026-09-30-221 GT, R-2026-09-30-228 HA)

**Run on 2026-12-29** by the founder, from a clean deploy checkout at
`e965886d063ab0b59db65a76fbc8790c9aa4b696` (#143's merge). The readings are in the
checkbox at the end of this section. Claude Code ran nothing hosted and observed nothing hosted:
every reading here was relayed by Cowork (R-2026-09-30-233 HF).
*Restated 2026-12-29 (R-2026-09-30-233 HF): until then this read "Not yet run. The founder runs it
after the pull request that adds 033 merges, one step at a time, and Cowork reads each result
before the next. Every command is written out here. Claude Code runs nothing hosted."*

**What 033 changes** (its header says why). A new job, every five minutes, ends a sign-in 24
hours after it began or 8 hours after its last use. Supabase Pro already refuses to renew those
same sign-ins, so **no ward is signed out by this that Pro would have kept**, and wards can keep
reporting throughout. It also corrects 024: a sign-in left idle is now deleted within 30 days of
its real end. And the health check learns to notice if the new job stops.

**The order matters.** The database first, then the new job's first run, then the two redeploys
in step 9. A dashboard built from this change reads a key that only 033 provides: deployed
before 033, `/api/health` would answer 503 `probe_failed` and the monitor would alert.

Make no change in the admin app from ten minutes before step 3 until step 5 has passed.

**Step 1: the deploy checkout, at the merged commit.** Set `DEPLOY_TREE` to its path first. It
prints one commit id. **It must be the merge commit of the pull request that adds 033; anything
else: stop.**

```bash
git -C "${DEPLOY_TREE:?set DEPLOY_TREE to the deploy checkout first}" fetch origin && git -C "$DEPLOY_TREE" checkout --detach origin/main
cd "${DEPLOY_TREE:?set DEPLOY_TREE to the deploy checkout first}" && git rev-parse HEAD
```

**Step 2: the dry run.** It changes nothing. **It must read:** thirty-two `already applied`
lines, one `WOULD APPLY` line naming `033_session_limits.sql`, and the count the list at the
top of this step states. **Anything else: stop and report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/run_migrations.sh --dry-run
unset DATABASE_URL
```

**Step 3: the public reading, before.** It changes nothing. **It must end `RECORDED:`.** Keep the
whole output: step 5 needs the command it prints on its last lines. `WAIT:` means wait as long
as it says and run this step again. **`STOP:` or `ERROR:`: do not apply; report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/readback_public_output.sh https://openbed.ng
unset DATABASE_URL
```

**Step 4: the apply.** Only when steps 2 and 3 have both read as they must. It applies one file
and must end by saying one was applied this run. **Any error: stop and report.** The file runs in
one transaction, so an error leaves nothing half done. Write down the time.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/run_migrations.sh
unset DATABASE_URL
```

**Step 5: the public reading, after.** Use the command that step 3 printed, with the fingerprint
already in it, in place of the second line below.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/readback_public_output.sh https://openbed.ng 'PASTE-THE-FINGERPRINT-HERE'
unset DATABASE_URL
```

- **`PASS:`** is what it must read. A `MOVED` line names a ward that reported in between;
  record it with the run.
- **`PASS (NO WARD COMPARED)` is NOT enough here** (R-2026-09-30-222 GU). **Send it to Cowork,
  and run no further step until Cowork answers.**
- **`WAIT:`** is not a verdict: wait as it says and run this step again.
- **`STOP:`** Run nothing further, and paste the whole output back.

**Step 6: the second dry run.** **It must read:** thirty-three `already applied` lines, 001
through `033_session_limits.sql`, no `WOULD APPLY` line, and a last line saying nothing is
pending. **Anything else: stop and report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/run_migrations.sh --dry-run
unset DATABASE_URL
```

**Step 7: who can execute what.** **It must end `PASS:`.** One line is new:
`app.end_overdue_auth_sessions() EXECUTE: none`. Every other line reads as after 032's apply.
**Anything else: stop and report.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/readback_function_grants.sh
unset DATABASE_URL
```

**Step 8: the new job, and what it has done.** Run it **at least six minutes after step 4**, so
the job has run once. It only reads, and prints no session and no account. **It must print these
eight lines and no others:**

```
openbed_check_withdrawn_facility_accounts 37 2 * * * on
openbed_end_overdue_auth_sessions */5 * * * * on
openbed_erase_lapsed_ward_logins 17 2 * * * on
openbed_prune_ended_auth_sessions 27 2 * * * on
openbed_refresh_lga_rollup */5 * * * * on
openbed_regenerate_snapshot * * * * * on
session job: RUNNING
sign-ins with no end set, or one past 24 hours: 0
```

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select jobname || ' ' || schedule || ' ' || case when active then 'on' else 'off' end from cron.job where starts_with(jobname, 'openbed_') order by 1"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select 'session job: ' || (app.scheduler_status() ->> 'session_job_state')"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select 'sign-ins with no end set, or one past 24 hours: ' || count(*) from auth.sessions where not_after is null or not_after > created_at + interval '24 hours'"
unset DATABASE_URL
```

- **`session job: STOPPED`** means it has not yet run and succeeded. Wait five minutes and run
  this step again. **`STOPPED` a second time: stop, report, and do not go on to step 9.**
- **A last number other than 0** can be somebody who signed in since the job last ran. Wait five
  minutes and run this step again. **Still not 0: stop and report.**

**Step 9: the two redeploys, from the same checkout.** The public dashboard, by
`docs/runbook-cloudflare-pages-beds-json.md`, and the admin app, by the section of this document
that deploys it. Then open `openbed.ng/api/health`: **it must read 200 and `openbed-ok`.** And
open System status in the admin app: **six jobs, all Running, and no caution line.**
`background_job` in the health answer means the database says the new job is not running: the
sensor runbook, section 2.

**The down migration is not applied here on anyone's own authority.** It stops the limits. A
sign-in already ended stays ended.

**Afterwards, the same day:** the frozen boundary is recorded with `33`, in the pull request that
records this apply: it is, on 2026-12-29 (R-2026-09-30-233 HF). The nightly backup compares the hosted
ledger with that record, so an apply without its record fails that night's backup.

- [x] On 2026-12-29, 033 applied, by the founder, from a clean deploy checkout at `e965886d063ab0b59db65a76fbc8790c9aa4b696` (#143's merge). Everything here is relayed by Cowork (R-2026-09-30-233 HF). **How it was run:** it began after that night's backup, which started at 03:55:07 UTC and was verified. **It differed from the steps above, on Cowork's word:** one script of Cowork's ran these same commands and stopped at the first unexpected result, as for 032. It is not in this repository. "check" (steps 1 to 3) ran twice: the first stopped because what was pasted was not a connection string, before the database was contacted; the second passed, and Cowork read it. "apply" then ran steps 1 to 8. **So Cowork did not read between steps 4 and 8: the script's own stops stood in for that.** **Step 2:** thirty-two `already applied` lines, one `WOULD APPLY` line naming `033_session_limits.sql`, and "1 migration(s) pending." **Step 3:** `RECORDED`, with beds.json `1/4:c32711760989`, facility_public `1:12660115781a`, lga_rollup `0:d41d8cd98f00` and newest event 86. **Step 4:** "Migrations complete (1 applied this run)." The ledger row reads 2026-12-29 04:08:31 UTC. **Step 5:** `WAIT` once, then **`PASS`: all four ward rows compared, none `MOVED`.** **Step 6:** thirty-three `already applied` lines, no `WOULD APPLY` line, "0 migration(s) pending." **Step 7:** `PASS`, 39 function lines, every one ok, with `app.end_overdue_auth_sessions() EXECUTE: none`. **Step 8:** exactly the eight lines: `session job: RUNNING`, and a last number of 0. **Cowork's own reading of hosted at 04:14 UTC:** 33 ledger rows, the last 033; six jobs, all active; the new job's first run started at 04:10:00 UTC and succeeded; `session_job_state` is `RUNNING`. The live bodies of `app.end_overdue_auth_sessions()`, `app.prune_ended_auth_sessions()` and `app.scheduler_status()` are byte for byte those in 033 at `e965886`, and `anon`, `authenticated` and `service_role` cannot execute the new function. There are 8 sign-in sessions: all 8 now have an end set, none is still live, and none ends later than 24 hours after it began. None was live before the apply either, so **nobody was signed out.** `openbed.ng/api/health`, from the dashboard built before 033, read 200 and `openbed-ok`: that dashboard does read past the fifth key, as predicted.
- [x] **Step 9, the two redeploys: done on 2026-12-29, by the founder.** Relayed by Cowork (R-2026-09-30-235 HH, R-2026-09-30-236 HI).
  - **The public dashboard,** from a clean deploy checkout at `2a0f00a`, deployment `3db22492`. Cowork ran `readback_pages.sh` in full against it at 09:28 UTC: PASS on every line, both hosts. `openbed.ng/version.json` names `2a0f00a`, not dirty. `openbed.ng/api/health` read 200, `openbed-ok`, no reasons. It was the first deploy since the build tools changed (#139), read back in full as R-2026-09-30-222 GU ordered.
  - **The admin app,** from a clean deploy checkout at `2a0f00a`, deployment `3809330f`. The founder ran `readback_admin.sh` through Cowork's script at about 13:29 UTC: PASS. Cowork read its log.
  - **System status:** on 2026-12-29 the founder, signed in as the operator, reported six jobs, all Running. The founder was not asked separately about a caution line. Cowork's own reading of hosted at 2026-12-31 00:35:45 UTC: six jobs active, the last run of each succeeded, `session_job_state` `RUNNING`.
  - *Restated 2027-01-01 (R-2026-09-30-236 HI): until then this box was open and read* "Step 9, the two redeploys. OWED: not done when this was recorded. The founder redeploys the public dashboard and the admin app after the pull request that records this apply has merged. Its readings, `openbed.ng/api/health` and System status, are recorded in a later pull request."
- [x] **The limits, proved on hosted: 2026-12-29 to 2026-12-31,** on the founder's own operator sign-in. Relayed by Cowork (R-2026-09-30-236 HI).
  - **The 24-hour end.** The sign-in began 2026-12-29 13:34:44 UTC. The job's 13:35:00 UTC run gave it an end of 2026-12-30 13:34:44 UTC, exactly 24 hours. Read by Cowork at 13:36:11 UTC.
  - **The 8-hour end.** The founder was asked to close the tab without signing out, and to stay out of the app. The sign-in was never refreshed. Its end became 2026-12-29 21:34:44 UTC: exactly 8 hours after its last use, and 16 hours sooner than the first end. Read by Cowork on 2026-12-31 at 00:33 UTC.
  - **The screen.** On 2026-12-31 the founder opened the admin app, and it asked for a sign-in.
  - **A second case, not planned.** A ward account signed in on 2026-12-30 at 08:46:42 UTC and was not refreshed. Its end is 16:46:42 UTC, exactly 8 hours later.
  - **The job.** At 2026-12-31 00:33 UTC it had run 533 times with no failure. Of 9 sign-in sessions, none lacks an end, and none ends later than 24 hours after it began.
  - **What this does not prove.** Supabase Pro's own two session limits were still on. The end times above are 033's work: they are the stored ends the job writes. The screen could have come from either. So `docs/runbook-backup.md` section 7, step 4 stands: prove it again after the move to Free, when 033 works alone.
  - *Restated 2027-01-01 (R-2026-09-30-236 HI): until then this box was open and read* "The limits, proved on hosted. OWED: this apply does not prove them. A real sign-in is seen to be given its 24-hour end, and an idle one is seen to be ended (R-2026-09-30-233 HF). No sign-in was live when 033 was applied, so neither has been seen on hosted."

### Expected output, including the one line that looks like a failure and is not

**On the hosted project today** (001 through 033 applied, and so does the repository
end), the dry run prints thirty-three `already applied` lines and:

```
0 migration(s) pending.
```

*Restated 2026-12-29 (R-2026-09-30-233 HF), in the change that records 033's hosted
apply.* Until then this block showed thirty-two `already applied` lines, one WOULD APPLY
line naming `033_session_limits.sql`, and a count of one -- right while hosted was at 032 and
the repository ended at 033. It is kept with the other dated runs rather than overwritten:

```
  WOULD APPLY     : 033_session_limits.sql   <- dry run
1 migration(s) pending.
```

*Restated 2026-12-27 (R-2026-09-30-228 HA), in the change that adds 033.* Until then this
block showed thirty-two `already applied` lines, no WOULD APPLY line, and a count of
zero -- right from 032's hosted apply while the repository ended at 032.

*Restated 2026-12-27 (R-2026-09-30-225 GX), in the change that records 032's hosted
apply.* Until then this block showed thirty-one `already applied` lines, one WOULD APPLY
line naming `032_backup_role.sql`, and a count of one -- right while hosted was at 031 and
the repository ended at 032. That is what the founder's dry run printed on 2026-12-27, and
the apply that followed ended with the last line below. It is kept with the other dated runs
rather than overwritten:

```
  WOULD APPLY     : 032_backup_role.sql   <- dry run
1 migration(s) pending.
Migrations complete (1 applied this run).   <- apply
```

*Restated 2026-12-27 (R-2026-09-30-223 GV), in the change that adds 032.* Until then this
block showed thirty-one `already applied` lines, no WOULD APPLY line, and a count of
zero -- right from 031's hosted apply while the repository ended at 031.

*Restated 2026-10-08 (R-2026-09-30-215 GN), in the change that records 031's hosted
apply.* Until then this block showed thirty `already applied` lines, one WOULD APPLY
line naming `031_facility_address.sql`, and a count of one -- right while hosted
was at 030 and the repository ended at 031. That is what the founder's dry run printed on
2026-10-08 (its tail was pasted: that line and the count), and the apply that followed
ended with the last line below. It is kept with the other dated runs rather than
overwritten:

```
  WOULD APPLY     : 031_facility_address.sql   <- dry run
1 migration(s) pending.
Migrations complete (1 applied this run).
```

*Restated 2026-10-08 (R-2026-09-30-214 GN), in the change that adds 031.* Until then this
block showed thirty `already applied` lines, no WOULD APPLY line, and a count of
zero -- right from 030's hosted apply while the repository ended at 030.

*Restated 2026-10-07 (R-2026-09-30-208 GH), in the change that records 030's hosted
apply.* Until then this block showed twenty-nine `already applied` lines, one WOULD APPLY
line naming `030_truncate_guard_audit_tables.sql`, and a count of one -- right while hosted
was at 029 and the repository ended at 030. That is what the founder's dry run printed on
2026-10-07 (its tail was pasted: that line and the count), and the apply that followed
ended with the last line below. It is kept with the other dated runs rather than
overwritten:

```
  WOULD APPLY     : 030_truncate_guard_audit_tables.sql   <- dry run
1 migration(s) pending.
Migrations complete (1 applied this run).
```

*Restated 2026-10-07 (R-2026-09-30-205 GE), in the change that adds 030.* Until then this
block showed twenty-nine `already applied` lines, no WOULD APPLY line, and a count of
zero -- right from 029's hosted apply while the repository ended at 029.

*Restated 2026-10-06 (R-2026-09-30-203 GC), in the change that records 029's hosted
apply.* Until then this block showed twenty-eight `already applied` lines, one WOULD APPLY
line naming `029_facility_reporting_approval.sql`, and a count of one -- right while hosted
was at 028 and the repository ended at 029. That is exactly what the founder's dry run
printed on 2026-10-06, and it is kept below with the other dated runs rather than
overwritten:

```
  WOULD APPLY     : 029_facility_reporting_approval.sql   <- dry run
1 migration(s) pending.
Migrations complete (1 applied this run).
```

*Restated 2026-10-06 (R-2026-09-30-201 GA), in the change that adds 029.* Until then this
block showed twenty-eight `already applied` lines, no WOULD APPLY line, and a count of
zero -- right from 028's hosted apply while the repository ended at 028.

*Restated 2026-10-01 (R-2026-09-30-177 FA-5 b), in the change that records 028's hosted
apply.* Until then this block showed twenty-seven `already applied` lines, one WOULD APPLY
line naming `028_operator_scheduler_status.sql`, and a count of one -- right while hosted
was at 027 and the repository ended at 028. That is exactly what the founder's dry run
printed on 2026-09-30, and it is kept below with the other dated runs rather than
overwritten:

```
  WOULD APPLY     : 028_operator_scheduler_status.sql   <- dry run
1 migration(s) pending.
Migrations complete (1 applied this run).
```

*Restated 2026-09-30 (R-2026-09-30-175 EY-1, EY-2), in the change that records 027's
hosted apply and adds 028.* Until then this block showed twenty-six `already applied`
lines, one WOULD APPLY line naming `027_scheduler_status.sql`, and a count of one --
right while hosted was at 026 and the repository ended at 027.

*Restated 2026-09-30 (R-2026-09-29-173 EW-1), in the change that adds 027.* Until then
this block showed twenty-six `already applied` lines, no WOULD APPLY line, and a count of
zero -- right from 025's and 026's apply while the repository ended at 026.

*Restated 2026-09-28 (R-2026-09-28-149 DY-1), in the change that records 025's and
026's hosted apply.* Until then this block described the state BEFORE that apply:
twenty-four `already applied` lines, two WOULD APPLY lines naming
`025_facility_reporter_role.sql` and then `026_facility_reporter_and_checks.sql`, and a
count of two. That is exactly what the founder's dry run printed on 2026-09-28, and it
is kept below with the other dated runs rather than overwritten.

*Restated 2026-09-27 (R-2026-09-27-144 DT l), in the change that adds 025 and 026.*
Until then this block showed twenty-four `already applied` lines, no WOULD APPLY line,
and a count of zero -- right from 024's apply while the repository ended at 024.

*Restated 2026-09-27 (R-2026-09-27-139 DO-1 a), in the change that records 024's
hosted apply.* Until then this block described the state BEFORE that apply:
twenty-three `already applied` lines, one WOULD APPLY line naming
`024_retention_jobs.sql`, and a count of one. That is exactly what the founder's dry
run printed on 2026-09-27, and it is kept below with the other dated runs rather than
overwritten.

*Restated 2026-09-27 (R-2026-09-26-136 DL-2), in the change that adds 024.* Until then
this block showed twenty-three `already applied` lines, no WOULD APPLY line, and a
count of zero -- right from 023's apply while the repository ended at 023.

*Restated 2026-09-25 (R-2026-09-25-105), in the change that records 022's and 023's
hosted apply.* Until then this block described the state BEFORE that apply:
twenty-one `already applied` lines, two WOULD APPLY lines naming
`022_one_operator_and_reactivation.sql` and then
`023_operator_register_location_and_phone.sql`, and a count of two. That is exactly
what the founder's dry run printed on 2026-09-25, and it is kept below with the other
dated runs rather than overwritten.

*Restated 2026-09-24 (R-2026-09-24-98 BZ-2 c), in the change that adds 023.* Until then
this block showed one WOULD APPLY line, naming 022, and `1 migration(s) pending.`,
which was right from 022's merge while the repository ended at 022.

*Restated 2026-09-24 (R-2026-09-24-90 BR-1 d), in the change that adds 022.* Until
then this block showed twenty-one `already applied` lines, no WOULD APPLY line, and
a count of zero -- right from 021's apply while the repository ended at 021.

*Restated 2026-09-24 (R-2026-09-24-85), in the change that records 021's hosted
apply.* Until then this block described the state BEFORE that apply: twenty
`already applied` lines, one WOULD APPLY line naming
`021_facility_agreement_and_contact_write.sql`, and a count of one. That is exactly
what the founder's dry run printed on 2026-09-24, and it is kept below with the
other dated runs rather than overwritten.

*Restated 2026-09-24 (R-2026-09-24-78), in the change that adds 021.* Until then
this block showed twenty `already applied` lines, no WOULD APPLY line, and a count
of zero -- right from 020's apply while the repository ended at 020.
*Restated 2026-09-24 (R-2026-09-24-77), in the change that records 020's hosted
apply.* Until then this block described the state BEFORE that apply: nineteen
`already applied` lines, one WOULD APPLY line naming
`020_operator_functions_and_listing.sql`, and a count of one. That is exactly what
the founder's dry run printed on 2026-09-24, and it is kept below with the other
dated runs rather than overwritten.

*Restated 2026-09-23 (R-2026-09-23-71), in the change that adds 020.* Until then
this block showed nineteen `already applied` lines, no WOULD APPLY line, and a
count of zero -- right while the repository ended at 019.

*Restated 2026-09-23 (R-2026-09-23-69), in the change that records 019's hosted
apply.* Until then this block described the state BEFORE that apply: eighteen
`already applied` lines, one WOULD APPLY line naming
`019_snapshot_single_read_and_mirror_integrity.sql`, and a count of one. That is
exactly what the founder's dry run printed on 2026-09-23, and it is kept below with
the other dated runs rather than overwritten.

*Restated 2026-09-23 (R-2026-09-23-66), in the change that adds 019.* Until then
this block showed eighteen `already applied` lines, no WOULD APPLY line, and a
count of zero -- right while the repository ended at 018.

*Restated 2026-09-22 (R-2026-09-22-52), in the change that records 018's hosted
apply.* Until then this block described the state BEFORE that apply: seventeen
`already applied` lines, one WOULD APPLY line naming
`018_close_mirror_read_and_push_surfaces.sql`, and a count of one. That is exactly
what the founder's dry run printed on 2026-09-22, and it is kept below with the
other dated runs rather than overwritten.

**The second dry run is part of an apply, not an optional extra.** It is the
reading recorded in the checkbox at the end of this section, and it is the half
that says the apply did what the first dry run promised.

**On 2026-09-28, when 025 and 026 were pending,** the same two commands printed this
(the founder's terminal output from the deploy checkout at `cd05de1`, relayed by Cowork,
fences 1 and 3 of "025 and 026's apply" above, R-2026-09-28-149 DY-1; the twenty-four
`already applied` lines are omitted, and the apply's echo carried 025's `ALTER TYPE`,
`INSERT 0 1` and `INSERT 0 0`, and 026's three expected DROP-IF-EXISTS NOTICEs):

```
  WOULD APPLY     : 025_facility_reporter_role.sql   <- dry run
  WOULD APPLY     : 026_facility_reporter_and_checks.sql   <- dry run
2 migration(s) pending.
Migrations complete (2 applied this run).                    <- apply
```

**On 2026-09-27, when 024 was pending,** the same two commands printed this (the
founder's terminal output from the deploy checkout at `3623d2b`, read back by Cowork,
fences 1 and 3 of "024's apply" above, R-2026-09-27-139 DO-1 a; the twenty-three
`already applied` lines are omitted, and the apply's echo carried the two expected
DROP-IF-EXISTS NOTICEs and `cron.schedule` ids 3, 4 and 5):

```
  WOULD APPLY     : 024_retention_jobs.sql   <- dry run
1 migration(s) pending.
Migrations complete (1 applied this run).                    <- apply
```

**On 2026-09-25, when 022 and 023 were pending,** the same two commands printed this
(the founder's terminal output from a checkout at `06fe479`, relayed by Cowork, run per
R-2026-09-25-103 CE-1; the twenty-one `already applied` lines are omitted). The apply's
echo was 022's `DO`, `CREATE INDEX`, `CREATE FUNCTION`, `CREATE FUNCTION`, `DO`,
`INSERT 0 1`, `INSERT 0 0`, then 023's `CREATE FUNCTION`, `DO`, `INSERT 0 1`,
`INSERT 0 0`: each file's own ledger row, then the runner's `ON CONFLICT` no-op.

```
  WOULD APPLY     : 022_one_operator_and_reactivation.sql   <- dry run
  WOULD APPLY     : 023_operator_register_location_and_phone.sql
2 migration(s) pending.
Migrations complete (2 applied this run).                    <- apply
```

**On 2026-09-24, when 021 was pending,** the same two commands printed this (the
founder's terminal output relayed by Cowork, fences 1 and 3 of "021's apply" above;
the twenty `already applied` lines are omitted, and the apply's echo ended `DO`,
`INSERT 0 1`, `INSERT 0 0` -- 021's own ledger row, then the runner's `ON CONFLICT`
no-op):

```
  WOULD APPLY     : 021_facility_agreement_and_contact_write.sql   <- dry run
1 migration(s) pending.
Migrations complete (1 applied this run).                    <- apply
```

**On 2026-09-24, when 020 was pending,** the same two commands printed this (the
founder's terminal output, fences 1 and 3 of "020's apply" above; the nineteen
`already applied` lines are omitted, and the apply's echo ended `DO`, `INSERT 0 1`,
`INSERT 0 0` -- 020's own ledger row, then the runner's `ON CONFLICT` no-op):

```
  WOULD APPLY     : 020_operator_functions_and_listing.sql   <- dry run
1 migration(s) pending.
Migrations complete (1 applied this run).                    <- apply
```

**On 2026-09-23, when 019 was pending,** the same two commands printed this (the
founder's terminal output; the eighteen `already applied` lines are omitted, and the
apply's echo was `DO`, `DO`, `DO`, `ALTER TABLE`, `CREATE FUNCTION`, `COMMENT`,
`REVOKE`, `DO`, `INSERT 0 1`, `INSERT 0 0` -- the last two are 019's own ledger row,
then the runner's `ON CONFLICT` no-op):

```
  WOULD APPLY     : 019_snapshot_single_read_and_mirror_integrity.sql   <- dry run
1 migration(s) pending.
Migrations complete (1 applied this run).                               <- apply
```

**On 2026-09-22, when 018 was pending,** the same two commands printed this -- the
run that closed the accumulation boundary (the seventeen `already applied` lines
are omitted):

```
  WOULD APPLY     : 018_close_mirror_read_and_push_surfaces.sql   <- dry run
1 migration(s) pending.
Migrations complete (1 applied this run).                         <- apply
```

**On 2026-09-17, when 017 was pending,** the same two commands printed this, and
the apply's echo mapped one-for-one to 017's statements in order, with the two
`cron.schedule` calls returning jobids 1 and 2 (the first cron jobs on the
project):

```
  WOULD APPLY     : 017_snapshot_schedule.sql   <- dry run
1 migration(s) pending.
Migrations complete (1 applied this run).       <- apply
```

**On 2026-09-16, when 014-016 were still pending,** the same two commands printed
this -- kept because it is what a project one apply behind looks like (the
thirteen `already applied` lines are omitted):

```
  WOULD APPLY     : 014_publish_ward_status.sql                 <- dry run, first
  WOULD APPLY     : 015_ward_status_history_text_category.sql   <- dry run, second
  WOULD APPLY     : 016_snapshot.sql                            <- dry run, third
3 migration(s) pending.
Migrations complete (3 applied this run).   <- apply
```

**On a virgin database** the two commands report **different numbers**, and the
second is lower:

```
33 migration(s) pending.          <- dry run
Migrations complete (32 applied this run).   <- apply
```

*Restated 2026-12-27 (R-2026-09-30-228 HA), in the change that adds 033. This block
read `32` and `31` -- right while the repository ended at 032. Observed on the local
stack in this change: a fresh `supabase db reset` followed by the runner's dry run
printed `33 migration(s) pending.`, and the apply printed `Migrations complete (32
applied this run).`*

*Restated 2026-12-27 (R-2026-09-30-223 GV), in the change that adds 032. This block
read `31` and `30` -- right while the repository ended at 031. Observed on the local
stack in this change: a fresh `supabase db reset` followed by the runner's dry run
printed `32 migration(s) pending.`, and the apply printed `Migrations complete (31
applied this run).`*

*Restated 2026-10-08 (R-2026-09-30-214 GN), in the change that adds 031. This block
read `30` and `29` -- right while the repository ended at 030. Observed on the local
stack in this change: a fresh `supabase db reset` followed by the runner's dry run
printed `31 migration(s) pending.`, and the apply printed `Migrations complete (30
applied this run).`*

*Restated 2026-10-07 (R-2026-09-30-205 GE), in the change that adds 030. This block
read `29` and `28` -- right while the repository ended at 029. Observed on the local
stack in this change: a fresh `supabase db reset` followed by the runner's dry run
printed `30 migration(s) pending.`, and the apply printed `Migrations complete (29
applied this run).`*

*Restated 2026-10-06 (R-2026-09-30-201 GA), in the change that adds 029. This block
read `28` and `27` -- right while the repository ended at 028. Observed on the local
stack in this change: a fresh `db:reset` printed `Migrations complete (28 applied this
run).`*

*Restated 2026-09-30 (R-2026-09-30-175 EY-2), in the change that adds 028. This block
read `27` and `26` -- right while the repository ended at 027. Observed on the local
stack in this change: a fresh `db:reset` printed `Migrations complete (27 applied this
run).`*

*Restated 2026-09-30 (R-2026-09-29-173 EW-1), in the change that adds 027. This block
read `26` and `25` -- right while the repository ended at 026. Observed on the local
stack in this change: a fresh `db:reset` printed `Migrations complete (26 applied this
run).`*

*Restated 2026-09-27 (R-2026-09-27-144 DT l), in the change that adds 025 and 026. This
block read `24` and `23` -- right while the repository ended at 024. Observed on the
local stack in this change: a fresh `db:reset` printed `Migrations complete (25 applied
this run).`*

*Restated 2026-09-27 (R-2026-09-26-136 DL-2), in the change that adds 024. This block
read `23` and `22` -- right while the repository ended at 023. Observed on the local
stack in this change: a fresh `db:reset` printed `Migrations complete (23 applied this
run).`*

*Restated 2026-09-24 (R-2026-09-24-98 BZ-2 c), in the change that adds 023. This block
read `22` and `21` -- right while the repository ended at 022. Observed on the local
stack in this change: a fresh `db:reset` printed `Migrations complete (22 applied this
run).`*

*Restated 2026-09-24 (R-2026-09-24-90 BR-1 d), in the change that adds 022. This block
read `21` and `20` -- right while the repository ended at 021.*

*Restated 2026-09-24 (R-2026-09-24-76), in the change that adds 021. This block
read `20` and `19` -- right while the repository ended at 020.*

*Restated 2026-09-23 (R-2026-09-23-71), in the change that adds 020. This block
read `19` and `18` -- right while the repository ended at 019. Observed on the
local stack in this change: a fresh `db:reset` printed `Migrations complete (19
applied this run).`*

*Restated 2026-09-23 (R-2026-09-23-69). This block read `18` and `17` -- right while
the repository ended at 018 -- and the change that added 019 did not restate it,
so from that merge it named a count one lower than a correct virgin run prints. It is
not one of the hosted expectations the guard parses; it was found by reading the
section for this restatement.*

**Thirty-two is correct there. Nothing was skipped.** Migration 001 creates the `app`
schema, the revoke wall and `app.schema_migrations` itself, so it cannot be
recorded by a ledger that does not exist yet. The runner applies and ledgers it
in a separate **bootstrap** step, and the apply loop then counts only what it
applied itself -- 002 through 033, which is thirty-two. The dry run has no bootstrap
branch: `is_applied` returns 0 while the ledger is absent, so it counts all
thirty-three as pending. The two numbers are measuring different things.
*Restated 2026-12-27 (R-2026-09-30-228 HA), in the change that adds 033; until then this
paragraph read thirty-one, 002 through 032, and thirty-two.*
*Restated 2026-12-27 (R-2026-09-30-223 GV), in the change that adds 032; until then this
paragraph read thirty, 002 through 031, and thirty-one.*
*Restated 2026-10-08 (R-2026-09-30-214 GN), in the change that adds 031; until then this
paragraph read twenty-nine, 002 through 030, and thirty.*
*Restated 2026-10-07 (R-2026-09-30-205 GE), in the change that adds 030; until then this
paragraph read twenty-eight, 002 through 029, and twenty-nine.*
*Restated 2026-10-06 (R-2026-09-30-201 GA), in the change that adds 029; until then this
paragraph read twenty-seven, 002 through 028, and twenty-eight.*
*Restated 2026-09-30 (R-2026-09-30-175 EY-2), in the change that adds 028; until then this
paragraph read twenty-six, 002 through 027, and twenty-seven.*
*Restated 2026-09-30 (R-2026-09-29-173 EW-1), in the change that adds 027; until then this
paragraph read twenty-five, 002 through 026, and twenty-six.*
*Restated 2026-09-27 (R-2026-09-27-144 DT l), in the change that adds 025 and 026; until
then this paragraph read twenty-three, 002 through 024, and twenty-four.*
*Restated 2026-09-27 (R-2026-09-26-136 DL-2), in the change that adds 024; until then
this paragraph read twenty-two, 002 through 023, and twenty-three.*

**Confirm it by the ledger, which is the artefact that matters, not by the
count:**

Expect the ledger query to return one row per forward migration file APPLIED TO
THAT PROJECT. **On hosted today that is `33`, with `0 migration(s) pending.` from the
dry run.** 033 was applied on 2026-12-29.
*Restated 2026-12-29 (R-2026-09-30-233 HF), in the change that records 033's hosted
apply; until then it read `32` with `1 migration(s) pending.`, 033 in the repository and
not yet applied.*
On 2026-12-27 the founder's second dry run after 032's apply printed thirty-two
`already applied` lines, 001 through 032, and no `WOULD APPLY` line, and Cowork read 32 rows in
the ledger.
*Restated 2026-12-27 (R-2026-09-30-228 HA), in the change that adds 033; until then it
read `32` with `0 migration(s) pending.`, right from 032's hosted apply while the
repository ended at 032.*
*Restated 2026-12-27 (R-2026-09-30-225 GX), in the change that records 032's hosted
apply; until then it read `31` with `1 migration(s) pending.`, 032 in the repository and
not yet applied.*
On 2026-10-08 the founder's second dry run after 031's apply ended with
`0 migration(s) pending.`; the founder pasted that tail only, so the thirty-one
`already applied` lines, 001 through 031, were not read, and the zero count is what
excludes any `WOULD APPLY` line.
*Restated 2026-12-27 (R-2026-09-30-223 GV), in the change that adds 032; until then it
read `31` with `0 migration(s) pending.`, right from 031's hosted apply while the
repository ended at 031.*
*Restated 2026-10-08 (R-2026-09-30-215 GN), in the change that records 031's hosted
apply; until then it read `30` with `1 migration(s) pending.`, 031 in the repository and
not yet applied.*
*Restated 2026-10-08 (R-2026-09-30-214 GN), in the change that adds 031; until then it
read `30` with `0 migration(s) pending.`, right from 030's hosted apply while the
repository ended at 030.*
On 2026-10-07 the founder's second dry run after 030's apply ended with
`0 migration(s) pending.`; the founder pasted that tail only, so the thirty
`already applied` lines, 001 through 030, were not read, and the zero count is what
excludes any `WOULD APPLY` line. On 2026-10-06 the founder's second dry run after 029's apply ended with
`already applied : 029_facility_reporting_approval.sql` and `0 migration(s) pending.`;
the founder pasted that tail only, so the twenty-nine `already applied` lines, 001
through 029, were not read, and the zero count is what excludes any `WOULD APPLY` line.
*Restated 2026-10-07 (R-2026-09-30-208 GH), in the change that records 030's hosted
apply; until then it read `29` with `1 migration(s) pending.`, 030 in the repository and
not yet applied.*
*Restated 2026-10-07 (R-2026-09-30-205 GE), in the change that adds 030; until then it
read `29` with `0 migration(s) pending.`, right from 029's hosted apply while the
repository ended at 029.*
*Restated 2026-10-06 (R-2026-09-30-203 GC), in the change that records 029's hosted
apply; until then it read `28` with `1 migration(s) pending.`, 029 in the repository and
not yet applied. The founder's second dry run after 028's apply, on 2026-09-30, read
twenty-eight `already applied` lines, 001 through 028.*
*Restated 2026-10-06 (R-2026-09-30-201 GA), in the change that adds 029; until then it
read `28` with `0 migration(s) pending.`, right while the repository ended at 028.*
*Restated 2026-10-01 (R-2026-09-30-177 FA-5 b), in the change that records that apply;
until then it read `27` with `1 migration(s) pending.`, naming
`028_operator_scheduler_status.sql`, in the repository and not yet applied. The founder's
second dry run after 027's apply, on 2026-09-30, read twenty-seven `already applied`
lines, 001 through 027.*
*Restated 2026-09-30 (R-2026-09-30-175 EY-1, EY-2), in the change that records 027's
hosted apply and adds 028; until then it read `26` with `1 migration(s) pending.`, 027 in
the repository and not yet applied.*
*Restated 2026-09-30 (R-2026-09-29-173 EW-1), in the change that adds 027; until then it
read `26` with `0 migration(s) pending.`, right while the repository ended at 026.*
*Restated 2026-09-28 (R-2026-09-28-149 DY-1), in the change that records that apply;
until then it read `24` with `2 migration(s) pending.`, naming
`025_facility_reporter_role.sql` and `026_facility_reporter_and_checks.sql`.*
*Restated 2026-09-27 (R-2026-09-27-144 DT l), in the change that adds 025 and 026; until
then it read `24` with `0 migration(s) pending.`, right while the repository ended at 024.*
*Restated 2026-09-27 (R-2026-09-27-139 DO-1 a), in the change that records that apply;
until then it read `23` with `1 migration(s) pending.`, naming `024_retention_jobs.sql`.*
*Restated 2026-09-27 (R-2026-09-26-136 DL-2), in the change that adds 024; until then
it read `23` with `0 migration(s) pending.`, right while the repository ended at 023.*
*Restated 2026-09-25 (R-2026-09-25-105), in the change that records that apply; until
then it read `21` with `2 migration(s) pending.`*
*Restated 2026-09-24 (R-2026-09-24-98 BZ-2 c), in the change that adds 023; until then
it read `21` with `1 migration(s) pending.`, right while the repository ended at 022.*
*Restated 2026-09-24
(R-2026-09-24-90 BR-1 d), in the change that adds 022; until then it read `21` with
`0 migration(s) pending.`, which was right from 021's apply while the repository ended
at 021: the founder's second dry run after that apply on 2026-09-24 read
twenty-one `already applied` lines, 001 through 021.* *Restated 2026-09-24
(R-2026-09-24-85), in the change that records 021's apply; until then it read `20` with
`1 migration(s) pending.`* *Restated 2026-09-24 (R-2026-09-24-78), in the change that adds 021;
until then it read `20` with `0 migration(s) pending.`, which was right from that
apply while the repository ended at 020.* *Restated 2026-09-24 (R-2026-09-24-77), in
the change that records that apply; until then it read `19` with
`1 migration(s) pending.`* *Restated 2026-09-23 (R-2026-09-23-71), in the
change that adds 020; until then it read `19` with `0 migration(s) pending.`, which
was right while the repository ended at 019.* *Restated 2026-09-23 (R-2026-09-23-69),
in the change that records that apply; until then it read `18` with
`1 migration(s) pending.`* *Restated 2026-09-23 (R-2026-09-23-67): this is the
FOURTH statement of the pending expectation in this section, and the change that added
019 restated the other three and missed it, so from that merge until this change it
read `18` with `0 migration(s) pending.` while a correct dry run printed one.
`tests/compliance/runbook_migration_expectation.test.ts` now reads this site too.*
(Restated 2026-09-22, R-2026-09-22-52; until then it read `17` and
`1 migration(s) pending.`, which is what the founder read minutes before the
apply.) **The ledger count and the pending count move together
and in opposite directions** — if one changes and the other does not, stop: the
apply did not do what the dry run said it would.
The first line waits silently for the connection string; the last removes it.

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -Atc "select count(*) from app.schema_migrations"
bash scripts/run_migrations.sh --dry-run
unset DATABASE_URL
```

Verified against a virgin local database on 2026-09-10: dry run 13 pending,
apply `12 applied this run`, ledger 13 rows, second dry run 0 pending.

On 2026-09-16, observed on hosted `klrlpxysjsjpdkeqdhvl`, after the apply of
014-016: ledger **16 rows**, second dry run `0 migration(s) pending.`

On 2026-09-17, observed on hosted `klrlpxysjsjpdkeqdhvl`, after the apply of 017:
ledger **17 rows**, second dry run `0 migration(s) pending.`

On 2026-09-22, observed on hosted `klrlpxysjsjpdkeqdhvl`, after the apply of 018:
ledger **18 rows**, second dry run `0 migration(s) pending.` **The pre-apply
readings were taken in the same session and are recorded in block B below**, which
is what makes each of them the other's failing half.

On 2026-09-23, observed on hosted `klrlpxysjsjpdkeqdhvl`, after the apply of 019
(the founder's terminal output, R-2026-09-23-69): ledger **19 rows**, second dry run
`0 migration(s) pending.` *Added 2026-09-23 (R-2026-09-23-70): R-2026-09-23-69's
restatement did not reach this list or the checkbox list at the end of this step.*

On 2026-09-24, observed on hosted `klrlpxysjsjpdkeqdhvl`, after the apply of 021 (the
founder's terminal output relayed by Cowork, R-2026-09-24-85): the second dry run read
twenty-one `already applied` lines and `0 migration(s) pending.`

On 2026-09-25, observed on hosted `klrlpxysjsjpdkeqdhvl`, after the one run that
applied 022 and 023 (the founder's terminal output relayed by Cowork,
R-2026-09-25-105): the second dry run read twenty-three `already applied` lines and
`0 migration(s) pending.`

### What happens if it dies partway -- documented, not discovered

Each migration is applied with **both** `--single-transaction` and
`ON_ERROR_STOP=1`. The two are only safe together:

| Missing flag | Failure |
|---|---|
| no `--single-transaction` | psql autocommits per statement, so a file failing at statement 7 of 12 leaves 1-6 **committed** and unledgered |
| no `ON_ERROR_STOP` | the transaction rolls back, every later statement fails, the closing COMMIT becomes a ROLLBACK -- **and psql exits 0**. The runner reports success over a database that received nothing |

Measured on this stack, not assumed: `--single-transaction` alone exits **0** on
a mid-file error; with `ON_ERROR_STOP` it exits **3**. Both roll back.

So a migration either applies completely or not at all, and because every
migration ends by inserting its own filename into `app.schema_migrations`, the
DDL and its ledger row commit together -- the schema and the ledger cannot
disagree about a file.

**Residual window:** the belt-and-braces `INSERT ... ON CONFLICT DO NOTHING` the
script runs *after* the file is a separate statement. If the connection drops in
between, the file is applied and already self-ledgered, so that insert was
redundant. **Recovery in every case is: run it again.** The runner skips ledgered
files and re-applies the rest, and
`tests/db/migration_idempotency.test.ts` is what makes re-application safe to
rely on.

Proven by `tests/db/migration_runner_atomicity.test.ts`, which plants a
mid-migration failure and asserts nothing applied and nothing ledgered.

Do **not** run `scripts/seed.sh`. It refuses any non-local database by design —
the seed inserts synthetic facilities that would be indistinguishable from real
ones.

- [x] On 2026-09-16, every forward migration applied, `016_snapshot.sql` last: ledger 16 rows, and the second dry run reported `0 migration(s) pending.`
- [x] On 2026-09-17, 017 applied, `017_snapshot_schedule.sql` last: dry run one `WOULD APPLY 017_snapshot_schedule.sql` and `1 migration(s) pending.`; apply `Migrations complete (1 applied this run).`; ledger 17 rows, and the second dry run reported `0 migration(s) pending.`
- [x] On 2026-09-22, 018 applied, `018_close_mirror_read_and_push_surfaces.sql` last, **2026-09-22 05:40:40 UTC**: ledger 17 rows before; dry run one `WOULD APPLY     : 018_close_mirror_read_and_push_surfaces.sql` and `1 migration(s) pending.`; apply echoed `DO`, `DO`, `INSERT 0 1`, `INSERT 0 0` then `Migrations complete (1 applied this run).`; ledger 18 rows, and the second dry run reported `0 migration(s) pending.` **The two `DO` blocks are 018's idempotent publication drop and its per-role revoke; `INSERT 0 1` is the migration ledgering itself and `INSERT 0 0` the runner's belt-and-braces `ON CONFLICT DO NOTHING`, which is a no-op precisely because the file had already ledgered itself.** This is the apply that closed the accumulation boundary (R-2026-09-22-52).
- [x] On 2026-09-25, 022 and 023 applied TOGETHER in one run, `023_operator_register_location_and_phone.sql` last (the founder's terminal output from a checkout at `06fe479`, read back by Cowork fence by fence, R-2026-09-25-105; run per R-2026-09-25-103 CE-1, not per the fences of "022's apply" and "023's apply" that expected one file each). Fence 1: twenty-one `already applied` lines (001-021), `WOULD APPLY` `022_one_operator_and_reactivation.sql` then `023_operator_register_location_and_phone.sql`, `2 migration(s) pending.`; fence 2: `beds.json` `0/0:543f06c0b0c4`, `facility_public`, `ward_public` and `lga_rollup` each `0:d41d8cd98f00`, the `FINGERPRINT` line `beds.json=0/0:543f06c0b0c4,facility_public=0:d41d8cd98f00,ward_public=0:d41d8cd98f00,lga_rollup=0:d41d8cd98f00`, `RECORDED`; fence 3: 022 echoed `DO`, `CREATE INDEX`, `CREATE FUNCTION`, `CREATE FUNCTION`, `DO`, `INSERT 0 1`, `INSERT 0 0` (matched by Cowork to 022's pre-check `DO` at :58, the index at :73, `provision_begin` at :81, `provision_complete` at :176, the grant block's `DO` at :278 (owner-only EXECUTE re-stated; the relay called it a post-check), its own ledger row at :300, then the runner's no-op), and 023 echoed `CREATE FUNCTION`, `DO`, `INSERT 0 1`, `INSERT 0 0` (its function at :44, its grant block's `DO` at :117, its own ledger row at :136, then the runner's no-op), then `Migrations complete (2 applied this run).`, so 022's `PLATFORM_ADMIN_DUPLICATES` pre-check passed; fence 4: all four parts ok, `NOTE: every count, before and after, is 0.`, `PASS (VACUOUS FOR B1)`; fence 5: twenty-three `already applied` lines (001-023), no `WOULD APPLY` line, `0 migration(s) pending.`; fence 6: against `packages/fixtures/function-grants.json` at `06fe479`, 29 lines, all ok, including `app.provision_begin(uuid, text, text)` and `app.provision_complete(uuid, uuid)` `EXECUTE: none`, `public.operator_register()` `EXECUTE: authenticated` and `public.rls_auto_enable()` ok under `(hosted-only)`, and the `PASS:` line. The -45 gate is unaffected: no facility and no ward_account row exists.
- [x] On 2026-09-24, 021 applied, `021_facility_agreement_and_contact_write.sql` last (the founder's terminal output from a deploy checkout at `f6889d4`, relayed by Cowork, R-2026-09-24-85): the six fences of "021's apply" above. Fence 1: twenty `already applied` lines (001-020), one `WOULD APPLY     : 021_facility_agreement_and_contact_write.sql`, `1 migration(s) pending.`; fence 2: `beds.json` 0/0 and `facility_public`, `ward_public`, `lga_rollup` each 0 rows, `RECORDED`; fence 3: 021 applied, the echo including two NOTICEs (`trg_facility_contact_version` and `trg_facility_agreement_project` do not exist, skipping, from their `DROP TRIGGER IF EXISTS`), `INSERT 0 1`, `INSERT 0 0` and `Migrations complete (1 applied this run).`; fence 4: all four parts ok against fence 2's fingerprint, `PASS (VACUOUS FOR B1)`; fence 5: twenty-one `already applied` lines (001-021), no `WOULD APPLY` line, `0 migration(s) pending.`; fence 6: 29 lines, all ok, `app.bump_row_version()` none, `operator_get_contact`, `operator_record_agreement`, `operator_record_contact` and `operator_register` each authenticated, `operator_list_facilities` absent, `public.rls_auto_enable()` ok (hosted-only), and the `PASS:` line.
- [x] On 2026-09-24, 020 applied, `020_operator_functions_and_listing.sql` last (the founder's terminal output from a deploy checkout at `4a6a9e9`, read back by Cowork, R-2026-09-24-77): the six fences of "020's apply" above. Dry run nineteen `already applied` lines and one `WOULD APPLY     : 020_operator_functions_and_listing.sql`, `1 migration(s) pending.`; before-reading `beds.json` 0/0 and every table 0 rows; apply `Migrations complete (1 applied this run).`; after-reading `PASS (VACUOUS FOR B1)`; second dry run twenty `already applied` lines and `0 migration(s) pending.`; fence 6 read 24 functions ok and ONE `WRONG`, `public.rls_auto_enable()`, Supabase's own event-trigger function, ruled hosted-only and inert by R-2026-09-24-77 BE-1. **Fence 6 is re-run once this change merges, and must read PASS.** Re-run 2026-09-24 from the deploy checkout at `f1d3a1f` (the founder's terminal output, relayed by Cowork, R-2026-09-24-80): 25 lines, all `ok`, including `ok public.rls_auto_enable() (hosted-only): anon,authenticated,service_role owner=postgres returns=event_trigger definer=true`, and last `PASS: every function in app, graphql_public and public is executable by exactly the roles packages/fixtures/function-grants.json names.` **020's apply is complete.**
- [x] On 2026-09-23, 019 applied, `019_snapshot_single_read_and_mirror_integrity.sql` last (the founder's terminal output, R-2026-09-23-69): ledger 18 rows before; dry run one `WOULD APPLY     : 019_snapshot_single_read_and_mirror_integrity.sql` and `1 migration(s) pending.`; apply echoed `DO`, `DO`, `DO`, `ALTER TABLE`, `CREATE FUNCTION`, `COMMENT`, `REVOKE`, `DO`, `INSERT 0 1`, `INSERT 0 0` then `Migrations complete (1 applied this run).`; ledger 19 rows, and the second dry run reported `0 migration(s) pending.` No `MIRROR_ORPHANS` and no `FACILITY_NAME_BLANK`. Read independently by Cowork the same day, read-only: 19 ledger rows, both constraints validated, the snapshot job succeeding every minute across the apply.

---


## 6. Verify the boundary by hand, against the hosted project  *(was §4)*

> **GOVERNED BY THE RESTATE RULE** (step 5, R-2026-09-21-50): this step states an
> expected HOSTED state that a migration can falsify, so it is restated in the change
> that ADDS the migration. It was not restated for 018, and that is the finding that
> widened the rule. No script can check this one — the expectation is a hosted reading.

Run these against the hosted project with the **publishable** key. **Since
migration 018, EVERY probe in this step must be refused — the schema probe, the
three mirror reads and the three writes alike.**

*Restated 2026-09-22 (R-2026-09-22-52), in the change that records 018's hosted
apply.* **Until 2026-09-22 this expectation was a PREDICTION derived from a local
database with 018 applied; it is now a hosted READING**, taken by the founder
minutes after the apply and recorded in the table below. The wording did not have
to change, which is the point worth noting: the change is in what stands behind it.
Before the apply this step could only be honest by saying so, and it did.

*Restated 2026-09-21 (R-2026-09-21-50), and it should have been restated in the
change that ADDED 018 — see the restate rule in step 5.* Until then this line read
*"the three mirror reads must **succeed**"*, which was true from 007 until 018
revoked `SELECT` on all three mirrors from `anon` and `authenticated`. Before that
it read *"Every one must fail"*, which was false for the reads. **The line has now
been wrong in both directions, eleven days apart**, which is the argument for the
rule rather than for a better memory.

**THE KEY MUST BE THE `sb_publishable_` ONE, NOT THE LEGACY `anon` JWT.**
Disabling legacy API keys on 2026-09-09 killed the legacy `anon` key as well as
the exposed `service_role` one — they are signed by the same secret. A probe
still written against the old format now fails at *authentication*, before
PostgREST ever consults a schema, and records a boundary that was never
exercised. That is a false negative of exactly the same shape as the "not 200"
rotation probe in `runbook-key-rotation.md`: the check passes for a reason
unrelated to what it guards. Take the key from the script, never from a
remembered value.

**AND NEVER RUN A PROBE ON AN EMPTY KEY.** Until 2026-09-13 both blocks below
did a bare `KEY="$(bash scripts/get_publishable_key.sh)"`. A script that fails
inside a command substitution leaves `KEY` empty and the shell carries on, so
every probe returned 401 -- which this runbook reads as "the key is wrong". The
script's own stop condition cannot reach past a caller's `$( )`. So the guard
lives here, at the caller: one check collapses any bad value to empty, and every
use refuses empty.

```bash
KEY="$(bash scripts/get_publishable_key.sh)" || KEY=
case "$KEY" in
  sb_publishable_?*) echo "key obtained" ;;
  *) echo "STOP: no usable publishable key. Do not run the probes -- a 401 now means nothing."; KEY= ;;
esac
SUPABASE_URL="https://klrlpxysjsjpdkeqdhvl.supabase.co"
```

With the guard above, an empty or malformed key can no longer reach a probe:
every use is `${KEY:?...}`, which refuses to run the command at all. So a 401
below means a REAL key was refused -- the key is wrong -- never that the boundary
held, and never that the key fetch quietly failed.

The schema probe. Expect HTTP 406, with a body naming `PGRST106`:

```bash
curl -s -w '\nHTTP %{http_code}\n' \
  "$SUPABASE_URL/rest/v1/facility?select=*" \
  -H "apikey: ${KEY:?no key -- refusing to probe}" -H "Accept-Profile: app"
```

All three mirrors, read and write. The checkboxes below claim all three, so the
probe covers all three -- `ward_public` alone did not reach what they claim.
**Since 018, the READ and the WRITE pass on the same condition: body code
`42501`** -- read the body, as the next paragraph explains.

**THE READ AND THE WRITE NOW RETURN THE SAME ANSWER, AND THAT IS WORTH KNOWING
BEFORE YOU READ THE OUTPUT.** MEASURED locally against a database with 018 applied:

```
HTTP 401
{"code":"42501","details":null,
 "hint":"Grant the required privileges to the current role with: GRANT SELECT ON public.ward_public TO anon;",
 "message":"permission denied for table ward_public"}
```

That is byte-for-byte the shape the WRITE has returned since 007. **So the write
probe no longer tells you anything the read probe has not already told you.** It is
kept, and its job has changed: it is now a regression check that would catch a
future `INSERT` grant, not independent evidence about today. Stated here because a
probe whose value has quietly changed is one people keep running for the old
reason.

```bash
for t in facility_public ward_public lga_rollup; do
  printf '== %s READ  ' "$t"
  curl -s -w '\nHTTP %{http_code}\n' "$SUPABASE_URL/rest/v1/$t?select=*" \
    -H "apikey: ${KEY:?no key -- refusing to probe}" | head -c 300
  printf '\n== %s WRITE ' "$t"
  curl -s -X POST "$SUPABASE_URL/rest/v1/$t" \
    -H "apikey: ${KEY:?no key -- refusing to probe}" -H "Content-Type: application/json" \
    -d '{}' -w '\nHTTP %{http_code}\n'
done
```

**"ANON REFUSED" IS READ OFF THE BODY, NEVER THE STATUS — reads as well as
writes since 018.** PostgREST maps a
Postgres privilege failure (SQLSTATE `42501`) on an anonymous request to **HTTP
401** — the same status a dead or wrong key produces. So a 401 here is compatible
with *the grant refused the write* and with *the key was never accepted*, and only
the body separates them. **The pass condition is `"code":"42501"` in the body.**
This is the same false-negative family this step already warns about for the
legacy key, one layer lower. *Recorded as a correction:* the stated read of this
check on 2026-09-13 was "not 401", which is wrong — 401 is exactly what the
passing result looks like.

**AND A LOCAL-VS-HOSTED ASYMMETRY, because the value above was derived locally and
this step runs on hosted** (`.claude/rules/test-conventions.md` section 4). MEASURED
2026-09-21, both sides:

| | a real key, table revoked | a GARBAGE key | no key at all |
|---|---|---|---|
| **local stack** | 401, body `42501` | 401, body `42501` | 401, body `42501` |
| **hosted** | 401, body `42501` | 401, `{"message":"Invalid API key"}` | 401, `{"message":"No API key found in request"}` |

**Locally the body rule does NOT discriminate a dead key from a revoked table; on
hosted it does.** Neither hosted refusal carries `42501`.

**AND THE HOSTED "real key, table revoked" CELL IS NOW MEASURED ON THE RELATIONS
THIS STEP ACTUALLY PROBES** (R-2026-09-22-52). When that table was taken on
2026-09-21 **no mirror was revoked on hosted** — 018 had not been applied — so
whatever relation gave that cell its value, it was not one of the three this step
asks about. It held, and it was standing on a neighbouring case. Since the apply of
2026-09-22 all three mirrors are revoked on hosted and all six probes return
`HTTP 401` with `"code":"42501"`, which is the cell measured where it is used. So the pass condition
here is sound where this step runs, and anyone reproducing it against the local
stack is not reproducing the discrimination. **This is the `$ANON_KEY` family
again** — a probe that passes because authentication failed rather than because the
boundary held — and the body code is what keeps it out.

**Results, 2026-09-13, project `klrlpxysjsjpdkeqdhvl`** (founder's run). **The
READ column is SUPERSEDED by migration 018 and is kept, not overwritten** — it is
what a correct project returned before the revoke, and step 5's pre-apply block
re-takes exactly this reading so the two can be compared. The WRITE column is
unchanged and still current: `anon` never held `INSERT`.

| Mirror | Read | Write |
|---|---|---|
| `facility_public` | HTTP 200 | HTTP 401, body code `42501` |
| `ward_public` | HTTP 200 | HTTP 401, body `{"code":"42501", … "permission denied for table ward_public"}` |
| `lga_rollup` | HTTP 200 | HTTP 401, body code `42501` |

- [x] `app` schema unreachable with the publishable key — check (a) 1 below, 406 / `PGRST106`
- [x] The three mirrors readable — 200 on all three, 2026-09-13. **SUPERSEDED by
      migration 018 (R-2026-09-21-50): after the hosted apply the correct reading
      is a REFUSAL, body code `42501`, on all three.** Left ticked as the dated
      record it is; the post-018 reading is a new box below.
- [x] **The three mirrors REFUSED — body code `42501` on all three** — 2026-09-22,
      founder's run on `klrlpxysjsjpdkeqdhvl` after 018's hosted apply
      (R-2026-09-22-52), key obtained under the guard (`key obtained`). READ **and**
      WRITE, all three:

      | Mirror | Read | Write |
      |---|---|---|
      | `facility_public` | HTTP 401, `{"code":"42501", … "permission denied for table facility_public"}` | HTTP 401, same body code |
      | `ward_public` | HTTP 401, `{"code":"42501", … "permission denied for table ward_public"}` | HTTP 401, same body code |
      | `lga_rollup` | HTTP 401, `{"code":"42501", … "permission denied for table lga_rollup"}` | HTTP 401, same body code |

      **The failing half is step 5's block B**, run on the same project earlier in
      the same session, before the apply: the same three reads returned `HTTP 200`. Two verdicts, one
      probe, one project, minutes apart — which is what method note 23 asks for and
      what this step could not supply on its own until today.
- [x] Anon write refused — body code `42501` on all three, 2026-09-13

### Check (a), HTTP half — run immediately after the apply

```bash
KEY="$(bash scripts/get_publishable_key.sh)" || KEY=
case "$KEY" in
  sb_publishable_?*) echo "key obtained" ;;
  *) echo "STOP: no usable publishable key. Do not run the probes -- a 401 now means nothing."; KEY= ;;
esac
REF=klrlpxysjsjpdkeqdhvl
```

**1.** Asking for the `app` schema must be refused with `PGRST106`, BEFORE any
policy is consulted. This is the boundary; RLS is the second line.

```bash
curl -s "https://$REF.supabase.co/rest/v1/facility?select=*" \
  -H "apikey: ${KEY:?no key -- refusing to probe}" -H "Authorization: Bearer ${KEY:?no key -- refusing to probe}" -H "Accept-Profile: app"
```

**2.** And by bare name: no `app` table may answer under the default profile.
**A 404 here can never detect `app` in `extra_search_path`, in either state.**
That setting only affects name, function and type resolution inside the
database; it never creates an endpoint, so a bare name 404s whether `app` is in
it or not. The only evidence for that checkbox is step 2's single-field probe --
never this loop. "No 200 for any name" only means something if check 1 above
returned exactly 406 / `PGRST106` in THIS shell. A dead key produces "no 200" too.

```bash
for t in facility ward_status audit_log facility_contact schema_migrations; do
  printf '%s -> ' "$t"
  curl -s -o /dev/null -w '%{http_code}\n' "https://$REF.supabase.co/rest/v1/$t?select=*" \
    -H "apikey: ${KEY:?no key -- refusing to probe}" -H "Authorization: Bearer ${KEY:?no key -- refusing to probe}"
done
```

- [x] (1) returns `PGRST106` / HTTP 406 — 2026-09-13: HTTP 406, body
      `{"code":"PGRST106", … "message":"Invalid schema: app"}`, with the exposed-schemas
      hint recorded in step 2
- [x] (2) returns no 200 for any name — 2026-09-13: `facility` 404, `ward_status` 404,
      `audit_log` 404, `facility_contact` 404, `schema_migrations` 404. Meaningful
      because (1) returned 406 under the same key in the same shell
- [x] Result recorded with a date — 2026-09-13, project `klrlpxysjsjpdkeqdhvl`

**WHY THIS IS A CURL STEP AND NOT A VITEST TEST.**
`tests/setup/global-setup.ts` gates the entire `db` project on a live
`DATABASE_URL` and on `app.schema_migrations` existing, so a hosted-only probe
cannot run there — and two of the four assertions in
`tests/db/rls_anon_reachability.test.ts` query the catalogue directly rather than
over HTTP. That is a design constraint, not a defect: hand checks belong in this
runbook. **Do not "fix" it by pointing the test suite at hosted.**

The catalogue half of check (a) — that `anon` holds no `USAGE` on `app`, and the
per-table enumeration — rides along with step 8 below, in the shell that already
holds `DATABASE_URL`. Splitting it that way costs no extra round trip and keeps
this half free of any credential.

**Catalogue half, result 2026-09-13, project `klrlpxysjsjpdkeqdhvl`.** It was
skipped when step 8 first ran and was run afterwards, so it is recorded here
rather than implied by step 8:

- `has_schema_privilege(<role>, 'app', 'USAGE')`: `anon` **f**, `authenticated`
  **f**, `service_role` **f**.
- `has_table_privilege('anon', <table>, 'SELECT')` across **all 16** tables in
  `app`: **f on every one** — `alert`, `audit_log`, `challenge`, `device`,
  `facility`, `facility_contact`, `facility_ops`, `invite`,
  `notification_outbox`, `referral`, `schema_migrations`, `system_heartbeat`,
  `ward_account`, `ward_alert_state`, `ward_status`, `ward_status_event`. 16 rows.

### The WIDENED grant sweep — run once when Bundle 3 lands (R-2026-09-22-57 A2)

**Why it widens.** The 2026-09-13 reading above covers **one role and one
privilege**: `anon` × `SELECT`. The local test it is the hosted counterpart of —
*"no client role holds any grant on any table in app"* in
`tests/db/rls_enabled_everywhere.test.ts` — covers **three grantees × every
privilege type × every table**. The hosted half has been the narrower of the two
since it was written, and **PR 3.4 adds the first functions executable by
`authenticated` since migration 014**, which is the change that makes the gap
matter rather than merely exist.

**Run it once, after Bundle 3's last pull request has merged and been applied.**
It is a hand check because nothing in the repository can reach the hosted
catalogue; that is a design constraint and not a defect (test-conventions §4).

**BOTH HALVES ARE RUN IN THE SAME SITTING, and the failing half FIRST.** A sweep
that can only ever return zero rows proves nothing, and "zero rows" is exactly what
a broken query returns. Do not record the result of the second block without the
output of the first.

**Half 1 — the failing half. It must return a row.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
BEGIN;
GRANT SELECT ON app.facility TO anon;
SELECT grantee, table_name, privilege_type
  FROM information_schema.table_privileges
 WHERE table_schema = 'app'
   AND grantee IN ('anon', 'authenticated', 'PUBLIC')
 ORDER BY grantee, table_name, privilege_type;
ROLLBACK;
SQL
unset DATABASE_URL
```

Expect **exactly one row**: `anon | facility | SELECT`. The `ROLLBACK` is what
removes the grant — the transaction never commits, so nothing is left behind even
if the block is interrupted. **If this returns no rows, the query is broken and
half 2 means nothing.**

**Half 2 — the real sweep. It must return no rows, and must count 17 tables.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 <<'SQL'
SELECT grantee, table_name, privilege_type
  FROM information_schema.table_privileges
 WHERE table_schema = 'app'
   AND grantee IN ('anon', 'authenticated', 'PUBLIC')
 ORDER BY grantee, table_name, privilege_type;

SELECT count(*) AS app_tables_enumerated
  FROM information_schema.tables
 WHERE table_schema = 'app' AND table_type = 'BASE TABLE';
SQL
unset DATABASE_URL
```

**The second query is the anti-vacuity half and it is not optional.** An empty
grant result is the same output whether the schema holds 16 tables with no grants
or holds none at all — a schema that had been renamed would report a clean
boundary. It must print **17**, matching the count the local test pins. That is 16
until 021 is applied; 021 adds `app.facility_agreement`, and this sweep runs once
Bundle 3's last migration is applied. *Restated 2026-09-24 (R-2026-09-24-76), in the
change that adds 021; until then it read 16.*

**The tables are enumerated FROM THE CATALOGUE, never from the list above.** A
literal list here would go stale the moment a migration adds a table, and would go
stale silently, in the direction that reports clean.

**Record the result under this heading with the date and the project ref**, in the
same shape as the 2026-09-13 reading: both halves' output, not a summary of them.

**Each half reads the connection string itself and removes it again** (step P's
rule; R-2026-09-25-113 CO-2). The `read -rs` line waits silently for it. *Restated
2026-09-25.* Until then both blocks read `$DATABASE_URL` from whatever shell they were
pasted into and left it exported. At H6 step 4 Cowork added the two lines by hand.
Both blocks already carried step P's PATH line first, and they still do.

**Result, 2026-09-25, project `klrlpxysjsjpdkeqdhvl`** (H6 step 4, R-2026-09-25-113).
Both halves were run in one sitting, the failing half first, and read by Cowork from
the founder's terminal:

- **Half 1:** `BEGIN`; `GRANT`; exactly one row, `anon | facility | SELECT`;
  `ROLLBACK`. The query sees a grant when one exists.
- **Half 2:** the grant query returned **(0 rows)**, and `app_tables_enumerated`
  read **17**, the count the local test pins.
- **PASS.** No client role (`anon`, `authenticated` or `PUBLIC`) holds any privilege
  on any of the 17 tables in `app` on hosted. This is the first hosted run of the
  widened sweep.

---


## 7. Postgres version — local and hosted, recorded  *(was §4b)*

| Where | Version | Source |
|---|---|---|
| Hosted | 17.6.1.**166** | Management API, 2026-09-09 |
| Local (`supabase start`) | 17.6.1.**167** | image `public.ecr.aws/supabase/postgres:17.6.1.167` |
| **Client** used for the hosted apply of 001-013 | `psql` **18.6** (Homebrew keg-only `libpq`, see step P) | `psql --version`, 2026-09-13 |
| **Client** used for the hosted apply of 014-016 | `psql` **18.6**, the same client | confirmed by the founder for the 2026-09-16 run (R-2026-09-16-03). **Not carried forward from the row above** -- an assumed client is the thing this row exists to prevent |
| **Client** used for the hosted apply of 017 | `psql` **18.6** | observed by the founder for the 2026-09-17 run (R-2026-09-17-01), not carried forward |
| **Client** used for the hosted apply of 018 | `psql` **18.6** | observed by the founder for the 2026-09-22 run (R-2026-09-22-52): `psql (PostgreSQL) 18.6`, printed by step P in that same session. Not carried forward |
| **Client** used for the hosted apply of 019 | **not reported** | the founder's 2026-09-23 output (R-2026-09-23-69) shows step P's PATH line and the Session pooler, and no `psql --version` line. Not carried forward from the row above |

**The client is newer than the server: psql 18.6 against server 17.6.1.166.**
The migrations applied on 2026-09-16 and 2026-09-17 went to project
`klrlpxysjsjpdkeqdhvl` through that client, and steps 6, 8 and 10 were run through
it on 2026-09-13. *(This read "All thirteen migrations" until 2026-09-21, four lines
above a sentence saying hosted holds 001 through 017. It was already wrong at 014
and nobody was counting; found in the 018 sweep, corrected to name the runs rather
than a number that has to be maintained.)* This table
previously recorded server versions only, which left the one tool every SQL
result above passed through unrecorded.

**Hosted now holds 001 through 033.** Migrations 014, 015 and 016 were applied on
2026-09-16 (R-2026-09-16-02), 017 on 2026-09-17 (R-2026-09-17-01), **018 on
2026-09-22 at 05:40:40 UTC (R-2026-09-22-52)**, **019 on 2026-09-23
(R-2026-09-23-69)**, **020 on 2026-09-24 (R-2026-09-24-77)**, **021 on 2026-09-24
(R-2026-09-24-85)**, **022 and 023 together, in one run, on 2026-09-25
(R-2026-09-25-105)**, **024 on 2026-09-27 (R-2026-09-27-139)**, **025 and 026
together, in one run, on 2026-09-28 (R-2026-09-28-149)**, **027 on 2026-09-30
(R-2026-09-30-175)**, **028 on 2026-09-30 (R-2026-09-30-177)**, **029 on 2026-10-06
(R-2026-09-30-203)**, **030 on 2026-10-07 (R-2026-09-30-208)**, **031 on 2026-10-08 (R-2026-09-30-215)**, **032 on 2026-12-27 at 04:10:31 UTC (R-2026-09-30-225)**, and **033 on 2026-12-29 at 04:08:31 UTC (R-2026-09-30-233)**; step 5 carries each run's output, its post-apply probe, the
owners read, the reader-policy read, 017's jobs read, 018's pre-apply reading and
read-back, and the frozen-boundary record.

*Restated 2026-12-29 (R-2026-09-30-233 HF), in the change that records 033's hosted
apply.* Until then this read *"Hosted now holds 001 through 032."*, its list ending at
032 on 2026-12-27 (R-2026-09-30-225).

*Restated 2026-12-27 (R-2026-09-30-225 GX), in the change that records 032's hosted
apply.* Until then this read *"Hosted now holds 001 through 031."*, its list ending at
031 on 2026-10-08 (R-2026-09-30-215).

*Restated 2026-10-08 (R-2026-09-30-215 GN), in the change that records 031's hosted
apply.* Until then this read *"Hosted now holds 001 through 030."*, its list ending at
030 on 2026-10-07 (R-2026-09-30-208).

*Restated 2026-10-07 (R-2026-09-30-208 GH), in the change that records 030's hosted
apply.* Until then this read *"Hosted now holds 001 through 029."*, its list ending at
029 on 2026-10-06 (R-2026-09-30-203).

*Restated 2026-10-06 (R-2026-09-30-203 GC), in the change that records 029's hosted
apply.* Until then this read *"Hosted now holds 001 through 026."* It was already out of
date: 027's and 028's records, on 2026-09-30, did not restate it. The dates and ruling
numbers added for 027 and 028 are the ones their own subsections in step 5 carry.

*Restated 2026-09-28 (R-2026-09-28-149 DY-1), in the change that records 025's and 026's
hosted apply.* Until then this read *"Hosted now holds 001 through 024."*

*Restated 2026-09-25 (R-2026-09-25-105), in the change that records 022's and 023's
hosted apply.* Until then this read *"Hosted now holds 001 through 021."*

*Restated 2026-09-24 (R-2026-09-24-85), in the change that records 021's hosted
apply.* Until then this read *"Hosted now holds 001 through 020."*

*Restated 2026-09-24 (R-2026-09-24-77), in the change that records 020's hosted
apply.* Until then this read *"Hosted now holds 001 through 019."*

*Restated 2026-09-23 (R-2026-09-23-69), in the change that records 019's hosted
apply.* Until then this read *"Hosted now holds 001 through 018."*

*Restated 2026-09-22 (R-2026-09-22-52), in the change that records 018's hosted
apply.* Until then this read *"Hosted now holds 001 through 017. Migration 018 is
merged and NOT applied — see step 5's 'next apply is 018' block, which is where that
closes."* It closed there, exactly as written. **This line is one of the five places
step 5's state is stated** (R-2026-09-21-51 A2), and it is in this table rather than
in step 5 because it is the one a reader checking the Postgres version arrives at
without passing step 5 at all.

**Same major and minor; the patch differs by one (166 vs 167).** No major-version
divergence to reason about, and the earlier record of "17.6.1 both" was true at
that precision but not at patch level.

**Do not read that as making step 8 less necessary.** The hosted append-only hand
check exists because a local green on a role-sensitive control is not a hosted
fact until the hosted role graph is observed. This paragraph used to give the
reason as "Supabase's `postgres` role is a superuser locally and is not hosted".
**Observed 2026-09-15, that is false on both sides:**
- local `postgres` is `rolsuper f`, `rolbypassrls t`;
- hosted `postgres` on `klrlpxysjsjpdkeqdhvl` is `rolsuper f`, `rolbypassrls t`.

The graphs match on those attributes (recorded in
the decision record, held outside this repository, "Hosted role rows
— R-2026-09-15-08"). Step 8's result stands on what it observed on hosted, not on
the old asymmetry.

Re-derive with:

Locally:

```bash
docker ps --format '{{.Image}}' | grep supabase/postgres
```

Hosted: the same Management API call as step 1.

---


## 8. Append-only, verified on the hosted role graph  *(was §5)*

**This is the step the local suite genuinely cannot stand in for**, and the reason
is specific rather than general.

`tests/db/append_only_enforcement.test.ts` proves the trigger fires locally,
which is strong evidence — but a local result is not a hosted fact until the
hosted role graph has been observed, and this step is where it is observed.
_Corrected 2026-09-15:_ this paragraph said `postgres` "is a superuser on a local
stack and is not on a hosted project". Observed, it is superuser on neither:
`rolsuper f` and `rolbypassrls t` both locally and on `klrlpxysjsjpdkeqdhvl`.

### The SQL this step used to carry was a no-op, and that is observed

It read:

```sql
update app.audit_log set action = 'tampered' where id = (select min(id) from app.audit_log);
delete from app.ward_status_event where id = (select min(id) from app.ward_status_event);
```

**Against empty tables that matches zero rows, and the triggers are
`FOR EACH ROW`: zero rows is zero firings, no exception, and a checkbox ticked
on nothing.** Not argued — observed: the probe below planted into both tables and
got back `audit_log id 1, event id 1`, so both were empty at the moment the old
statements would have run. It is replaced by a plant-then-assert block.

### The probe — run verbatim, connected with `DATABASE_URL` (step P first)

The first line waits silently for the connection string: paste it and press
Enter. **The last line removes it from the shell.** Those two lines were added on
2026-09-14; until then this block had no `read` of its own and relied on the
variable step 5 left exported for the rest of the session. **The SQL between the
heredoc markers is unchanged from the run recorded below.**

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" <<'SQL'
begin;
do $probe$
declare
  fid uuid; wid uuid; eid bigint; aid bigint; n integer; msg text;
  ok_u boolean := false; ok_d boolean := false;
begin
  insert into app.facility (name, lga, state, lat, lng, public_phone_e164)
    values ('ZZ_PROBE_ROLLED_BACK','Ikeja','Lagos',6.6,3.35,'+2348000000000')
    returning id into fid;
  insert into app.ward_status (facility_id, category, offering, bed_count)
    values (fid,'ICU_ADULT','OFFERED',3) returning id into wid;
  insert into app.ward_status_event
    (ward_status_id, facility_id, category, offering, bed_count, accepting, state, source, version)
    values (wid, fid,'ICU_ADULT','OFFERED',3,true,'OK','WARD',1) returning id into eid;
  insert into app.audit_log (facility_id, ward_category, action, new_value, version)
    values (fid,'ICU_ADULT','probe.append_only','{"bed_count":3}'::jsonb,1) returning id into aid;
  raise notice 'CONTROL PASS: inserts accepted. audit_log id %, event id %', aid, eid;

  begin
    update app.audit_log set action = 'tampered.probe' where id = aid;
    get diagnostics n = row_count;
    raise notice 'LEG 1 FAIL: update not refused, % row(s) changed', n;
  exception when others then
    msg := SQLERRM;
    if msg like 'APPEND_ONLY_VIOLATION%' then ok_u := true;
      raise notice 'LEG 1 PASS trigger: %', msg;
    elsif SQLSTATE = '42501' then
      raise notice 'LEG 1 PARTIAL grant-only, trigger never reached: %', msg;
    else raise notice 'LEG 1 FAIL wrong reason [%]: %', SQLSTATE, msg;
    end if;
  end;

  begin
    delete from app.ward_status_event where id = eid;
    get diagnostics n = row_count;
    raise notice 'LEG 2 FAIL: delete not refused, % row(s) removed', n;
  exception when others then
    msg := SQLERRM;
    if msg like 'APPEND_ONLY_VIOLATION%' then ok_d := true;
      raise notice 'LEG 2 PASS trigger: %', msg;
    elsif SQLSTATE = '42501' then
      raise notice 'LEG 2 PARTIAL grant-only, trigger never reached: %', msg;
    else raise notice 'LEG 2 FAIL wrong reason [%]: %', SQLSTATE, msg;
    end if;
  end;

  if ok_u and ok_d then raise notice 'RESULT: BOTH LEGS PROVED ON THE HOSTED ROLE GRAPH';
  else raise notice 'RESULT: NOT PROVED';
  end if;
end
$probe$;
rollback;
SQL
unset DATABASE_URL
```

**Three properties of this block are load-bearing. An edit that loses any one of
them turns it back into a rubber stamp:**

1. **The `CONTROL PASS` notice fires before the two legs.** "Both refused" can
   then never be satisfied by a broken connection, a missing table or a failed
   plant — without the control line there is no result.
2. **SQLSTATE `42501` is reported separately from `APPEND_ONLY_VIOLATION`.** A
   grant-level refusal can never be recorded as the trigger firing; it reports
   `PARTIAL grant-only`.
3. **AND IT IS THE ONLY HOSTED `insert into app.facility` WRITTEN DOWN ANYWHERE
   — which makes the `rollback;` load-bearing for section 4b, not just for
   hygiene (R-2026-09-21-45).** If that line is ever changed to `commit;`, or the
   session dies between the insert and the rollback leaving the row committed,
   **this probe creates the first facility row** and whatever section 4b still
   lists as open stops being theoretical. **After running this step, re-check:**

   **Step P's PATH line is carried in below**, because this block calls `psql` itself.

   ```bash
   export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
   psql "$DATABASE_URL" -tAc "select count(*) from app.facility"
   ```

   **Stop condition: `0`.** Anything else means the probe left a row behind.

4. **The whole thing rolls back.** These tables are append-only, so a planted row
   that committed could never be removed.

### Result, 2026-09-13, project `klrlpxysjsjpdkeqdhvl`

Output, verbatim:

```
BEGIN
NOTICE:  CONTROL PASS: inserts accepted. audit_log id 1, event id 1
NOTICE:  LEG 1 PASS trigger: APPEND_ONLY_VIOLATION: UPDATE on app.audit_log is not permitted
NOTICE:  LEG 2 PASS trigger: APPEND_ONLY_VIOLATION: DELETE on app.ward_status_event is not permitted
NOTICE:  RESULT: BOTH LEGS PROVED ON THE HOSTED ROLE GRAPH
DO
ROLLBACK
```

Trigger state:

```
 trg_audit_log_append_only         | app.audit_log         | A
 trg_ward_status_event_append_only | app.ward_status_event | A
(2 rows)
```

**The role, which is what makes this result exact:** `current_user = postgres`,
`session_user = postgres`. Migration 010 revokes `UPDATE` and `DELETE` from
`anon`, `authenticated` and `service_role` — **not from `postgres`**. So
`postgres` still held both privileges, and **the trigger is what refused.** That
is the defence-in-depth layer holding for the one role the grant layer
deliberately does not cover, on the hosted role graph where `postgres` is not a
superuser (observed 2026-09-15: `rolsuper f`, `rolbypassrls t` — and the same
locally, so this holds on both).

**What this does NOT prove:** the **grant** leg on hosted. No update or delete was
attempted as `anon`, `authenticated` or `service_role`, so the revocations were
not exercised here. Only the trigger leg is proved.

- [x] Both legs PASS **via the trigger** (`APPEND_ONLY_VIOLATION`, not `42501`), as
      `postgres`, after `CONTROL PASS` — 2026-09-13
- [x] Both triggers present with `tgenabled = A`, on `app.audit_log` and
      `app.ward_status_event` — 2026-09-13

### ID gaps in the append-only tables are expected — read this before auditing them

**The rolled-back probe permanently consumed `app.audit_log` id 1 and
`app.ward_status_event` id 1.** Identity sequences are non-transactional: a value
handed out inside a transaction that rolls back is never handed out again. **The
first real row in each table is id 2.**

**A gap in the id sequence of an append-only table is NOT evidence of a deleted
row.** Any rolled-back or failed insert leaves one. Without this note, the first
person to audit these tables finds a missing row 1 in a table that cannot lose
rows. What would indicate tampering is the trigger not being `tgenabled = A` —
the check above — not a gap. The same note sits beside the id column in
`database/migrations/005_app_audit_referral_outbox_tables.sql`.

---


## 9. Magic-link single-use — an INHERITED assumption, so probe it  *(was §5b)*

`app.invite` used to carry `token_hash UNIQUE`, and that constraint was doing
single-use enforcement. It is gone: Supabase auth now mints, expires, validates
and resends the link, and a second credential store here would have had no minter
and no validator.

**That trade converts an assertion we owned into an assumption about a vendor.**
Removing our own enforcement is right; inheriting someone else's without a probe
is exactly the Clause 5 shape — a mechanism believed present that nothing
establishes. The Self-Check Protocol already requires that every Postgres feature
behave as claimed *in the version Supabase actually runs* rather than as inferred;
the same discipline applies to hosted auth.

Verified empirically on the hosted project **on 2026-09-14, project
`klrlpxysjsjpdkeqdhvl`, hosted GoTrue v2.196.0. The step is partly closed.** What
remains is blocked by the built-in email sender's rate limit, not by a failure.

- [x] A **signup-type** link cannot be consumed twice: 200, then 403
      `otp_expired`. The positive control ran immediately before the refusal,
      in the same shell, so the refusal cannot be a malformed call.
- [ ] A **magiclink-type** link cannot be consumed twice. Not run: the rate
      limit ended the sitting.
- [ ] An expired link is refused **on real time alone**. Not proved; see the
      near-miss below.
- [x] Recorded: the Supabase auth version these were observed against,
      **v2.196.0**

### The two link types, and what actually decides between them

The emailed link carries a `type`, and the verify body must echo it: GoTrue
looks a `signup` token up by the account's confirmation token and a `magiclink`
token by its recovery token, so the wrong type finds nothing.

**The account decides the type, not the request.** An address GoTrue has never
seen, or one whose email is not yet confirmed, is sent a `signup` link. A
confirmed account is sent a `magiclink` link. `create_user` does not choose
between them: it defaults to `true`, so omitting it sends the same request, and
`false` only refuses an address GoTrue does not know. This was read in the GoTrue
v2.196.0 source (supabase/auth, internal/api/otp.go and
internal/api/magic_link.go) on 2026-09-14, and matches what the local harness
recorded in `tests/setup/auth.ts`.

With Confirm email on, the first request for a new address therefore yields
`signup`, and every request after that link has been consumed yields
`magiclink`.

### The commands, as run on 2026-09-14

Step P first. The first block is the key guard, and it must print `KEY OK`. Its
only other command is a read-only GET, so it complies with step P's
stop-condition rule.

```bash
KEY="$(bash scripts/get_publishable_key.sh)" || KEY=
case "$KEY" in
  sb_publishable_?*) echo "KEY OK" ;;
  *) echo "STOP: no usable publishable key." ; KEY= ;;
esac
REF=klrlpxysjsjpdkeqdhvl
curl -s "https://$REF.supabase.co/auth/v1/health" -H "apikey: ${KEY:?no key}"
```

Observed:

```text
{"version":"v2.196.0","name":"GoTrue","description":"GoTrue is a user registration and authentication API"}
```

The next block requests a link. It changes hosted state: it creates the account
if absent and sends an email. So it is its own block, run only after the block
above printed `KEY OK`.

```bash
curl -s -X POST "https://$REF.supabase.co/auth/v1/otp" \
  -H "apikey: ${KEY:?no key}" \
  -H "Content-Type: application/json" \
  -d '{"email":"security@openbed.ng","create_user":true}' \
  -w '\nHTTP %{http_code}\n'
```

Observed: `{}` and `HTTP 200`. The emailed link had this shape:

```text
https://<ref>.supabase.co/auth/v1/verify?token=<TOKEN>&type=signup&redirect_to=http://localhost:3000
```

The next block consumes the link at the public endpoint with the publishable
key. It mirrors `verifyToken` in `tests/setup/auth.ts`, and this is the only leg
single use lives in. At the silent prompt, paste the `token` value from the link.
To test a second use, run the block again and paste the same value.

Four properties of it are deliberate; keep all four:

1. **The token reaches curl on stdin, through `printf`.** `printf` is a shell
   builtin, so the token never becomes a process argument that the process list
   can show. Steps 1 and 4 still have that exposure; see step P.
2. **`read -rs`**, so the token is neither echoed nor kept in history.
3. **The response is filtered.** A successful verify returns a live access token
   and refresh token. The `jq` reduces the response to a summary, so no session
   credential reaches the terminal or a transcript.
4. **It ends with `unset TOKEN BODY`.** That line was added after the run, under
   step P's credential rule: until it runs, `BODY` holds the live session.

```bash
read -rs TOKEN
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
BODY="$(printf '{"type":"signup","token_hash":"%s"}' "${TOKEN:?no token}" | \
  curl -s -X POST "https://$REF.supabase.co/auth/v1/verify" \
    -H "apikey: ${KEY:?no key}" -H "Content-Type: application/json" \
    --data-binary @- -w '\n%{http_code}')"
echo "$BODY" | tail -1
echo "$BODY" | sed '$d' | jq -c 'if .access_token then {result:"SESSION ISSUED", token_type, expires_in, email:.user.email} else . end'
unset TOKEN BODY
```

Observed:

```text
first use    200
             {"result":"SESSION ISSUED","token_type":"bearer","expires_in":3600,"email":"security@openbed.ng"}
same token   403
             {"code":403,"error_code":"otp_expired","msg":"Email link is invalid or has expired"}
```

**The test identity this run created was removed on 2026-09-25** (R-2026-09-25-115
CQ-3). It is the disclosure address's test login: created 2026-09-14 16:14:43 UTC,
confirmed, last signed in at 16:27:26 UTC, and never given an `app.ward_account` row.
- **How:** the founder deleted it in the dashboard (Authentication -> Users -> Delete
  user).
- **Read back:** `auth.users` with no `app.ward_account` row returned **0 rows**.
- **Why:** it served no purpose, and it was the only Auth user at a published address.
  With sign-ups off, an existing user can still request an OTP. Repeated requests for
  it could spend the project-wide 30 emails an hour and block every ward's link
  (section 12.1).

**Any future probe on hosted uses a throwaway `example.invalid` address, as H2's did,
or removes its identity in the same sitting.**

### A 403 from this endpoint never means one thing, so every 403 here needs a same-type 200

`POST /auth/v1/verify` returns **one** refusal body, 403 `otp_expired` with
"Email link is invalid or has expired", for four different situations:

- **A token the lookup cannot find.** The `type` chooses which stored token the
  hash is matched against, so a token verified with the wrong type finds nothing,
  and so does one that was never issued. GoTrue v2.196.0 (supabase/auth,
  internal/api/verify.go) returns the body above at line 664.
- **A token that has aged past Email OTP Expiration.** It is found, judged
  expired, and gets the same body from a different branch, at line 692.
- **A token already consumed.** Its refusal was observed on 2026-09-14, above,
  and the body is the same.

**So on this endpoint a 403 never distinguishes a spent token, a token malformed
for its type, and an aged one.** That is a property of the endpoint, not a
judgement about any particular run, and no amount of care in reading the 403
recovers the difference.

**The only thing that gives any 403 in this step a meaning is a 200 at the same
type, first, in the same shell.** The 200 establishes that the key, the request
shape and the type are right. Only then can a later 403 be attributed to the
property under test. That governs every 403 in this step: the signup single-use
result above, and steps 4 and 7 of the closing procedure below. **A 403 without
its same-type 200 is not a weak result. It is no result.**

### Why real-time expiry is NOT proved: the near-miss

A `magiclink` token did return 403 after more than 120 seconds. No `magiclink`
verify had returned 200 in that shell. By the mechanism above, that 403 is what a
spent token, a request malformed for the type and an aged token all return, so it
carries no information about expiry. It is recorded as a data point, not a pass
and not a close call.

It is the dead-key 401 (the fallback entry in §8 of
`.claude/rules/test-conventions.md`) and step 8's empty-table no-op in a third
costume: a check reporting the expected refusal for a reason unrelated to what it
guards.

Signup single use is proved precisely because its 403 has that 200.

### Expiry is a dashboard value, and restoring it is part of the procedure

The setting is the dashboard field **Email OTP Expiration**, in seconds. No API
call was used.
- Observed at 3600, set to 120, then 300, for the attempt, and **restored to 3600
  by the founder.** The project's value is 3600.
- Lowering it changes production auth, so restoring it is a step of this
  procedure, not an afterthought. It is also the **last** step, for the reason
  given in the closing procedure below.

### Rate limit and Site URL, observed

- **HTTP 429 on the fourth OTP request of the sitting.** The count is what makes
  "the built-in sender cannot support this procedure" a measurement rather than an
  impression. That makes custom SMTP a prerequisite for facility one. It is
  recorded **once**, as one item with the email provider's written processor
  agreement, in the open processor obligations of
  the decision record, held outside this repository. Point to it there;
  do not restate it here.
- **`redirect_to=http://localhost:3000` in both links examined.** That is the
  Supabase default Site URL. A ward clicking a real link today would be sent to
  their own machine. See the Site URL row of the un-automatable table at the end
  of this runbook.

### Entering the Site URL and redirect URLs (H3, R-2026-09-23-71 D, amended by R-2026-09-23-72 AZ-1)

**Entered on 2026-09-25** by the founder in the Supabase dashboard, as part of H3,
exactly as listed below and with no wildcards, on the founder's report and dashboard
screenshots read by Cowork (R-2026-09-25-108). Custom SMTP was configured in the same
sitting, through Proton (§12.1's checkbox). **The `redirect_to` reading below is
CLOSED: PASS on 2026-09-25**, at H6 step 6, by script (R-2026-09-25-113). The operator's
link read `https://admin.openbed.ng/`, both as sent and decoded, and its host was this
project's own Auth host. It was also the first real email through Proton. *Restated
2026-09-25 (R-2026-09-25-113).* Until then this sentence read "**The `redirect_to`
reading below is still OPEN:** it is taken at H6 step 6, by script, never by eye."

**The processor agreement is not done, and it gates facility one, not H6**
(R-2026-09-25-108 CJ-2). Proton's s.29 agreement, the s.41 transfer basis and log
retention are pending the founder's approval (the email-provider row of the open
processor obligations in the decision record, held outside this repository).
Until that agreement is approved, no hospital or ward address is sent a link. H6 may
run before it: at H6 the only address Proton sends to is the operator's sign-in
address, Paddie Health's own role address in a mailbox Proton already hosts.

*Restated 2026-09-30 (R-2026-09-30-174 EX-3).* The processor agreement is done: CJ-2 is
CLOSED and its box at 12.4 step 1 is ticked.

*Restated 2026-09-25 (R-2026-09-25-108).* Until then this read: "**Not done yet.**
Entered by the founder in the Supabase dashboard, as part of H3, together with custom
SMTP and its processor agreement. Until all three are done, no ward and no operator can
receive a working sign-in link."

Enter **exactly these strings**, with no wildcards:

- **Site URL:** `https://app.openbed.ng`
- **Redirect URLs** — two entries, each ending in `/`:
  - `https://app.openbed.ng/`
  - `https://admin.openbed.ng/`

The redirect entries end in `/` because that is exactly what both apps send:
`redirect_to=<their origin>/`. They are entered as sent, so that nothing depends on
how Supabase Auth matches one string against another (-72 AZ-1). The Site URL has no
`/`.

`openbed.ng` is never an auth redirect target: the public site has no session to land.

**Read back after entering them: where the admin link lands.** **If Auth does not match
a redirect, it falls back to the Site URL silently.** An operator's link would then take
them to `app.openbed.ng`, the ward console. There an operator has no ward, so the
console shows an empty list, which looks like a sign-in that worked. The local stack
cannot show this: there, the Site URL and every redirect share the host `127.0.0.1`.
So, once SMTP works and the admin app exists, request an operator sign-in link and,
**before clicking it**, read the `redirect_to` in the emailed link:

- **Pass:** it is exactly `https://admin.openbed.ng/`.
- **STOP, on any other value**, and above all on the Site URL (`https://app.openbed.ng`).
  That value means the entry did not match and Auth fell back without saying so. Do
  not click the link. Report its `redirect_to`, but never the rest of the link, which
  carries the sign-in token. Do not add a wildcard to make it pass.

**This read is done only with the script PR 3.4b adds, never by eye (R-2026-09-24-73
BA-1).** Until that script exists, no operator sign-in link is requested. By eye, one
correct link can read two ways. Auth percent-encodes `redirect_to` when it holds `&`,
`=` or `#`, and leaves it plain otherwise. Read in GoTrue's source, 2026-09-24: the
function is `encodeRedirectURL`. The one hosted link on record was plain (step 9,
2026-09-14). An email provider's click tracking can also rewrite the whole link. The
script decodes the value before it compares, prints both forms, and refuses a link that
does not point at the project's own Auth host.

PR 3.4b also gives the ward console a stop message for a session with no ward, together
with the admin app the read needs.

Record the exact strings entered, and the observed `redirect_to`, in the Site URL row
of the un-automatable table below, with the date.

### Hosted and local ran the same GoTrue on 2026-09-14: a snapshot, not a discharge

**Covered by tests: the local-integration leg only, against GoTrue v2.196.0**
(the build shipped by Supabase CLI 2.117.0, printed by the `golden-path` job on
every run from `/auth/v1/health`). `tests/e2e/golden-path.test.ts` mints a link
through the admin API, consumes it at the public `POST /auth/v1/verify`, and
asserts that a second use and an expired link are both refused with HTTP 403
`otp_expired`.

**Supabase can upgrade hosted auth at any time and without notice, while the CLI
pins the local version.** On 2026-09-14 the two matched: hosted `/auth/v1/health`
reported v2.196.0. The local single-use and expiry-refusal legs were therefore
proved against the binary hosted was running that day.

**That does not discharge any box above.** It is a snapshot that the next hosted
upgrade silently invalidates, and no test in this repository can reach hosted.
The boxes remain the only control over the hosted property.

Two details that change what the local leg proves, recorded because a reader
deciding whether these boxes are still needed will decide from them:

- Expiry is FORCED, by ageing `auth.users.confirmation_sent_at` past
  `otp_expiry`. Established by controlled probe with a positive control -- ageing
  `auth.one_time_tokens.created_at` instead has no effect at all. So what is
  proved is that GoTrue refuses a token whose sent-at is outside the window, not
  that it expires one on its own after an hour of real time.
- Only the email TRANSPORT is bypassed: the link is minted through the admin API,
  and the consumption leg runs for real over HTTP with the anon key. Nothing in the
  suite mints a session without consuming a link. *Restated 2026-09-23
  (R-2026-09-23-66): this read "`[local_smtp]` is disabled", which stopped being
  true when the mail catcher was turned on for
  `tests/db/ward_signin_request_live.test.ts` -- the one test where delivery is the
  property. The harness above still bypasses the transport, by choice.*

### How step 9 closes, so nobody re-derives it

**Precondition: custom SMTP is configured** (the email-provider row of the open
processor obligations in
the decision record, held outside this repository). After that it
takes two emails and about five minutes, using the three blocks above.
`security@openbed.ng` is now confirmed, so every link it is sent is `magiclink`.

1. Run the key block. It must print `KEY OK`.
2. Run the link-request block. Check that the emailed link says `type=magiclink`.
3. Run the verify block with `"type":"magiclink"` in place of `"type":"signup"`.
   That word is the only change. It must print 200 and `SESSION ISSUED`. **This
   is the control.**
4. Run the verify block again with the same token. It must print 403
   `otp_expired`. Tick the magiclink single-use box.
5. In the dashboard, lower Email OTP Expiration (2026-09-14 used 120).
6. Run the link-request block for a second link, then wait past the lowered
   expiry.
7. Run the verify block with `"type":"magiclink"` and the second token. It must
   print 403 `otp_expired`. Tick the expiry box. The 200 in step 3 is what gives
   this 403 its meaning.
8. **Only then** restore Email OTP Expiration to 3600, and confirm the dashboard
   shows 3600. **This order is load-bearing, not tidiness. Do not reorder it for
   neatness** — for example, by restoring the setting straight after the second
   link is sent.
   - GoTrue does not stamp an expiry onto a link when it is sent. It judges
     expiry **when the link is verified**, comparing the link's sent-at time
     against the setting **in force at that moment** (supabase/auth v2.196.0,
     internal/api/verify.go, lines 685–692 and 791–793).
   - So restoring 3600 before step 7 puts the aged link back inside the window.
     Step 7 then prints **200** where 403 is required.
   - **That is a false fail, and it points the wrong way.** It reads as "hosted
     GoTrue does not enforce expiry", which is a finding about the vendor, when
     the only defect is the order the steps were run in.

Record the hosted auth version again when these are run. A change from v2.196.0
is a finding in its own right.

---


## 10. Realtime publication  *(was §6)*

> **GOVERNED BY THE RESTATE RULE** (step 5, R-2026-09-21-50): this step states an
> expected HOSTED state that a migration can falsify, so it is restated in the change
> that ADDS the migration. It was not restated for 018, and its stop condition would
> have returned `f` on a correct project. No script can check this one — the
> expectation is a hosted reading.

**EXACTLY the expected set, not "the expected ones are present".** A presence
check passes with a fourth table published, and a fourth published table is a
fourth stream of DELETE payloads nobody reviewed. So assert set equality, with no
schema filter — a table from any schema reddens it. The first line waits silently
for the connection string; the last line removes it from the shell. In the output,
the middle query's `publication_empty` column is the assertion: **PASS is `t`**.

**SINCE MIGRATION 018 THE EXPECTED SET IS EMPTY.** 018 removes all three mirrors
from `supabase_realtime`; this repository publishes nothing to Realtime after it.

*Restated 2026-09-22 (R-2026-09-22-52), in the change that records 018's hosted
apply.* **This was an expectation until 2026-09-22 and is now a hosted reading** —
the founder's post-apply run returned zero rows, `publication_exists t` and
`publication_empty t`, recorded in the checkbox below. Its failing half is step 5's
block B, which returned all three mirrors from the same query before the apply.

*Restated 2026-09-21 (R-2026-09-21-50), and it should have been restated in the
change that ADDED 018 — see the restate rule in step 5.* Until then the query
compared against `array['facility_public','lga_rollup','ward_public']` and PASS was
`exactly_three = t`. **After 018's hosted apply that query returns `f` on a
correct project** — a stop condition that fails on success, which is precisely what
step 5 says teaches people to ignore stop conditions. It was left behind by #61 and
found by a sweep.

**The discipline is unchanged and is the whole point: set equality, not a presence
check.** An empty expectation is the easiest of all to satisfy by accident — a
query against the wrong publication name returns no rows too — so the FIRST query
below now establishes that the publication EXISTS before the second asserts it is
empty.

**Step P's PATH line is carried in below**, because this block calls `psql` itself.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" <<'SQL'
select schemaname, tablename from pg_publication_tables
 where pubname = 'supabase_realtime' order by tablename;

select exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       as publication_exists;

select coalesce(array_agg(tablename::text order by tablename), '{}')
       = '{}'::text[] as publication_empty
  from pg_publication_tables where pubname = 'supabase_realtime';

select relname, relreplident from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
 where n.nspname = 'public' and relname in ('facility_public','ward_public','lga_rollup');
SQL
unset DATABASE_URL
```

- [x] The publication contains **exactly** `facility_public`, `lga_rollup`,
      `ward_public` — 2026-09-13, project `klrlpxysjsjpdkeqdhvl`: those three,
      exactly 3 rows. **SUPERSEDED by migration 018 (R-2026-09-21-50).** Left
      ticked as the dated record it is.
- [x] **`publication_exists` is `t` AND `publication_empty` is `t`** — 2026-09-22,
      founder's run on `klrlpxysjsjpdkeqdhvl` after 018's hosted apply
      (R-2026-09-22-52). Both, in that order — the first is what stops an empty
      result from meaning "wrong publication name", and it is `t`, so the empty set
      below is an empty publication rather than a missing one. The first query
      returned **`(0 rows)`**, and `relreplident` is still `d` on all three.
      **Failing half: step 5's block B**, where the same `pg_publication_tables`
      query against the same project returned
      `facility_public, lga_rollup, ward_public` before the apply.
- [x] `relreplident` is `d` for all three — **MOOT since 018, not false.** These
      tables are no longer published, so no DELETE payload leaves them at all; the
      check is kept as a tripwire for the day one is published again, and the
      observed values below are still correct. —
      **never `f`.** `FULL` ships the whole old row in a DELETE payload, Realtime
      DELETE events are not RLS-filtered, and quiet mode removes rows by DELETE.
      2026-09-13: `facility_public` d, `ward_public` d, `lga_rollup` d

The local half is asserted by `tests/db/config_drift.test.ts`, per 013's header —
**and since 018 it asserts that the publication EXISTS and that its membership
equals the (now empty) list in `packages/fixtures/public-relations.json`**, which
is the same exists-then-compare shape as the two queries above. The
`relreplident` half is unchanged. These checkboxes are the hosted half.

---


## 11. Keys  *(was §7)*

- [ ] **OPENS WHEN BUNDLE 3 SHIPS A SERVER. Do not tick before then.**
      `service_role` key stored in the server-side secret store only.

      **There is no server yet, so there is no server-side secret store for this
      to describe.** Ticking it would certify a store that does not exist — the
      phantom Clause 4 of `.claude/rules/code-pipeline.md` forbids. What is
      observed instead, 2026-09-13, project `klrlpxysjsjpdkeqdhvl`:

      - The key exists in Supabase and in **no repository file**.
      - There is **no `.env` at the repository root**, and none is tracked.
      - **No `NEXT_PUBLIC_*` or `VITE_*` assignment exists anywhere in the
        tree.** The only `VITE_` names in application code are two **reads** of
        public values in `apps/ward-console/src/main.ts`
        (`VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`).
        - **SUPERSEDED 2026-09-22 — it is ONE read now, not two**
          (R-2026-09-22-59). `VITE_SUPABASE_URL` is gone: the origin is tracked
          configuration in `packages/origins/origins.json`. The reading above is
          left as it was taken, because a dated observation is not rewritten to
          match a later state; **the conclusion it supports is unchanged and
          strengthened** — one fewer public value is carried in an untracked file.
      - **Every `service_role` string in the repository is a name, never a key
        value.** It is the Postgres role name in SQL and test code, and otherwise
        the filename of `scripts/lint_no_service_role_in_bundle.sh` where other
        files cite it; that guard's detection patterns in
        `scripts/scan_bundle_credentials.mjs`; comments about the legacy JWT in
        `scripts/get_publishable_key.sh`; a comment in `supabase/config.toml`; the
        key's *name* field in
        `packages/fixtures/supabase-api-keys-response.redacted.json`; and prose in
        docs, rules and sprint kickoffs.
- [x] It appears in no `NEXT_PUBLIC_*` or `VITE_*` variable anywhere — 2026-09-13,
      per the observed state above
- [ ] Rotation procedure read: [`runbook-key-rotation.md`](runbook-key-rotation.md)
      — the founder's own attestation, left for them to tick

---


## 12. Operating the service: H3, H5, H6, the operator, facilities, withdrawal and erasure

Written by PR 3.4b-app C (R-2026-09-24-88 BP-13, as amended by R-2026-09-24-97). **H3
(12.1), H5 (12.2) and H6 (12.3) have run on hosted, all on 2026-09-25**
(R-2026-09-25-108, -110 and -113). **12.4 to 12.6 have NOT YET RUN.** Every step below is
a founder step, and nothing is run until Cowork has read its text. The operator's own
sign-in address is **never written here**. It is "the operator's sign-in address",
typed at run time (R-2026-09-24-89 BQ-1). *Restated 2026-09-25 (R-2026-09-25-113).*
Until then the second sentence read "**NOT YET RUN.**"

**The hosted order, in full** (R-2026-09-25-103 CE-2):
1. 022 and 023, applied together in one run (section 5, six fences): **done on
   2026-09-25** (R-2026-09-25-105);
2. H2, sign-ups off (section 3): **done on 2026-09-25** (R-2026-09-25-106);
3. H3 (section 9's entry, plus 12.1 below): **entered on 2026-09-25** (R-2026-09-25-108),
   and 12.1's minimum interval read as 60 seconds on 2026-09-25 (R-2026-09-25-110);
4. H5, the Worker redeploy (12.2): **done on 2026-09-25** (R-2026-09-25-110);
5. H6 (12.3), which ends with the operator bootstrap and an empty register: **done on
   2026-09-25** (R-2026-09-25-113). **The admin app is live at `admin.openbed.ng`;**
6. facility creation (12.4), which is **BLOCKED** by the one remaining **hosted** gate,
   R-2026-09-25-108 CJ-2 (the email provider's s.29 processor agreement, not yet
   approved), **and** by every open item in the decision record with the trigger "before
   facility one". Both are listed at 12.4 step 1 (R-2026-09-25-116 CR-1). The -45 gate
   (step 4b) is **clear since 2026-09-25**: the backup restore drill passed
   (R-2026-09-25-115).

*Restated 2026-09-25 (R-2026-09-25-115).* Until then item 6 read: "facility creation
(12.4), which is **BLOCKED by two gates, both open**: (a) the -45 gate, step 4b, whose
row 5, the backup restore drill, has never run; and (b) R-2026-09-25-108 CJ-2, the email
provider's s.29 processor agreement, not yet approved. Either one alone blocks it."

*Restated 2026-09-30 (R-2026-09-30-174 EX-3).* Item 6 no longer names CJ-2 as a gate: it is
CLOSED. Facility creation (12.4) waits on every open item at 12.4 step 1 whose trigger is
"before facility one".

*Restated 2026-09-25 (R-2026-09-25-113).* Until then items 5 and 6 read: "5. H6 (12.3),
which ends with the operator bootstrap and an empty register; 6. and only when step 4b
reads CLOSED on every row: facility creation (12.4)."

*Restated 2026-09-25 (R-2026-09-25-105), per R-2026-09-25-103 CE-2.* Until then the
order read: 1. 022's apply; 2. H2; 3. H3; 4. PR C merged; 5. 023's apply; 6. H5; 7. H6;
8. facility creation, only when step 4b reads CLOSED on every row. The runner cannot
apply 022 alone, so 022 and 023 were applied together, and PR C had merged (`4e28cdb`,
R-2026-09-24-99). Moving 023 ahead of H2 and H3 is safe: it only adds `lat`, `lng` and
`public_phone_e164`, already public for a listed facility, to an operator-only read,
and neither H2 nor H3 depends on its absence.

### 12.1 H3 — what C adds to it (R-2026-09-24-93 BU-1 e)

H3's Site URL, redirect URLs and custom SMTP are entered and read back as section 9's
"Entering the Site URL and redirect URLs (H3 …)" says. C adds two things.

**Read once, and record here: the hosted Auth rate limits and the email frequency
window.** Dashboard -> Authentication -> Rate Limits, and the email provider's minimum
interval between emails to one address. Locally the interval is 1 second. **The hosted
value is 60 seconds**, read on 2026-09-25 (R-2026-09-25-110). *Restated 2026-09-25
(R-2026-09-25-110).* Until then this read "**The hosted value is [unverified]** until
this reading is recorded".

- [x] Hosted rate limits and email frequency window, as read (date, values, Cowork's reading)
  - **On 2026-09-25, read in full** (R-2026-09-25-110): the rate limits and SMTP settings below, and the minimum interval, 60 seconds.
  - **On 2026-09-25, read in part** (the founder's report and dashboard screenshots, Cowork's reading, R-2026-09-25-108):
    - **Rate limits,** Dashboard -> Authentication -> Rate Limits: emails 30 per hour (project); SMS 30 per hour (greyed, unused); token refreshes 150 per 5 minutes per IP; token verifications 30 per 5 minutes per IP; anonymous sign-ins 30 per hour per IP (greyed, unused); sign-ups and sign-ins 30 per 5 minutes per IP; Web3 30 per 5 minutes per IP (greyed, unused).
    - **Custom SMTP, via Proton:** host `smtp.protonmail.ch`, port 587, sender and username `support@openbed.ng`, sender name OpenBed. The password is a Proton SMTP token named `supabase-auth`, and it is recorded nowhere.
    - **The minimum interval between emails: 60 seconds.** Supabase's SMTP settings, "Minimum interval per user", read by the founder on 2026-09-25 and relayed by Cowork (R-2026-09-25-110). *Restated 2026-09-25 (R-2026-09-25-110).* Until then this line read: "The minimum interval between emails: NOT YET READ. The relayed reading carried a blank the founder was to fill in before pasting, and it arrived unfilled. This box stays unticked, and "[unverified]" above stands, until the number is read."

**Open item (R-2026-09-25-115 CQ-4): the email limit is project-wide.** The 30 emails an
hour above are shared by the whole project. With sign-ups off, OTP requests for any
known existing address can still spend them, and a spent hour blocks every ward's
sign-in link. The fix is to revisit the limit, or to throttle per address at the
Worker. **Trigger: the second facility, or the first 429 a ward sees.**

**The waiting rule, which H6 relies on.** After any sign-in request, and after H2's step
4 probe, **wait out that frequency window, 60 seconds on hosted, before asking again for
the same address.** A
second request inside the window is refused with 429, and that refusal reads exactly
like a broken sign-in. Since A.2, provisioning mints no link at all, so the only
requests are the operator's own and H2's probe.

### 12.2 H5 — the Worker redeploy, so the admin calls pass api.openbed.ng

**After PR C merges, and before H6's deploy.** The Worker forwards only what
`supabase-proxy/allow-list.json` lists. C adds sixteen entries: eight operator calls, and
the eight preflights. Until the Worker is redeployed, every admin call through
`api.openbed.ng` is refused by the Worker, and the admin app says so by name.

Redeploy through the Worker's wrapper, and read it back, exactly as
`docs/runbook-cloudflare-worker-proxy.md` says. Cowork runs the probes. Then, at H6 step
2, `scripts/readback_admin.sh`'s last probe reads `x-openbed-proxy: forwarded` on
`operator_register`. **`refused` there means this step has not landed.**

- [x] H5: Worker redeployed at the merged commit, and its read-back PASS (date, commit, Cowork's reading)
  - **On 2026-09-25** (the founder's terminal from the deploy checkout at `b056ad1cf5e864ebab3bff3f95e0fdf023ff8d22`, and the Cloudflare connector; Cowork's reading, R-2026-09-25-110). `b056ad1` is after PR C's merge, and `supabase-proxy/` is identical at the two commits.
    - **The checkout:** refreshed to HEAD `b056ad1`, `npm ci` clean.
    - **The deploy:** `bash scripts/deploy_worker.sh supabase-proxy` printed that HEAD is on `origin/main` and the tree is clean; stamp `b056ad1`, clean; wrangler 4.134.0; `DONE`, naming `b056ad1`, on attempt 1 of 12. It was run twice from the same checkout (a double paste), producing versions `89920e04-149c-49a1-99a7-1587ced00d59` and then **`895ae17d-d603-4f21-94b0-439cacf5c497`, the one live**. Same commit both times.
    - **`bash scripts/readback_worker.sh https://api.openbed.ng`:** probe 1 `401`, `sb-project-ref` `klrlpxysjsjpdkeqdhvl`, `forwarded`; probe 2 GET `200` `forwarded`, HEAD `405` `forwarded`; probe 3 `404`, `refused`, body `{"message":"not forwarded by the OpenBed proxy"}`; the stamp: commit `b056ad1`, dirty false, HEAD `200` with `x-openbed-proxy: stamp`. `PASS`.
    - **Probe 4, by Cowork** through the Cloudflare connector (`workers_get_worker_code`, `supabase-proxy`): the bundled `allow_list_default` equals `supabase-proxy/allow-list.json` at `b056ad1`, entry for entry. That is `forward`: 12 POST (otp; token with query `grant_type=refresh_token`; `my_facility_wards`; `publish_ward_status`; the eight `operator_*` calls), 1 GET (`/auth/v1/settings`) and 12 OPTIONS preflights; `direct_origin_exceptions` `snapshot_current` and `/auth/v1/verify`; `refusal_probes` `GET /rest/v1/`. The bundle contains `not forwarded by the OpenBed proxy`, `/__openbed/version` and `grant_type=refresh_token`, and `version_default` names `b056ad1`, dirty false. `PASS`.

### 12.3 H6 — the admin app goes live, and the operator exists

**Its preconditions come first. Each is a reading, not a memory. STOP at the first
that does not hold:**

1. PR 3.4b-app A.2 is merged (`78f1e00`: met on 2026-09-24).
2. 022 is applied on hosted, with its six fences read as they must (section 5): met on
   2026-09-25, together with 023 (R-2026-09-25-105).
3. H2 is done: sign-ups off, with its checkbox ticked and Cowork's reading: met on
   2026-09-25 (R-2026-09-25-106).
4. H3 is done: the Site URL, the redirect URLs, custom SMTP, and 12.1's reading.
   **Met on 2026-09-25** (R-2026-09-25-108, completed by R-2026-09-25-110): the Site URL,
   the redirect URLs and custom SMTP are entered, and 12.1's reading is complete,
   including the minimum interval of 60 seconds. The `redirect_to` reading is H6 step
   6's, not this precondition's. *Restated 2026-09-25 (R-2026-09-25-110).* Until then
   this read "Met in part on 2026-09-25 (R-2026-09-25-108): … 12.1's minimum interval is
   not yet read, so this precondition is NOT met."
   **The email provider's processor agreement does not gate H6** (R-2026-09-25-108
   CJ-2): at H6 the only address Proton sends to is the operator's sign-in address,
   Paddie Health's own role address in a mailbox Proton already hosts. It gates facility
   one: no hospital or ward address is sent a link until it is approved.
5. PR 3.4b-app C is merged (`4e28cdb`: met on 2026-09-24, R-2026-09-24-99).
6. H5 is done (12.2): met on 2026-09-25 (R-2026-09-25-110), live Worker version
   `895ae17d-d603-4f21-94b0-439cacf5c497` at `b056ad1`.
7. 023 is applied on hosted, with its six fences read as they must (section 5,
   R-2026-09-24-98 BZ-2 d). Without it, the admin register reads every facility as
   unreadable. Met on 2026-09-25, together with 022 (R-2026-09-25-105).

**On 2026-09-25 every precondition above was met on hosted, and read by Cowork**
(R-2026-09-25-110 CL-2): A.2, 022, H2, H3 including the interval, C, H5 and 023. **H6
may begin while the pull request recording H5 is still open.** The runbook catches up
when that pull request lands. The readings, not the merge, are what each precondition
needs.

**Then, in this order (R-2026-09-24-97 BY-1). Each step's STOP stops everything below it.**

**Step 1 — the project, the hosts, Access and the service token** (founder; the first
command from the deploy checkout, the rest in the Cloudflare dashboard), in this order
(R-2026-09-25-111 CM, as amended by R-2026-09-25-112 CN):

a) Create the Pages project, from the deploy checkout:

```bash
npx wrangler pages project create openbed-admin --production-branch main
```

b) In Zero Trust, add the login method **GitHub**: the founder's account, with
   two-factor on. Test it from the dashboard before going on.

c) **Create** a self-hosted Access application named "OpenBed admin":
   - hostnames `admin.openbed.ng`, `openbed-admin.pages.dev` and
     `*.openbed-admin.pages.dev`, so that the production alias and every preview
     deployment are behind it too (R-2026-09-24-89 BQ-2 a);
   - login methods: GitHub only, with the one-time PIN **off**;
   - policy "Founder": Allow, Include the founder's identity email only. That address
     is never written in this repository.

d) Issue the service token `openbed-admin-readback`. Its Client ID and Secret go into
   the founder's password manager and nowhere else. Then add a **second policy** to
   the application: **Service Auth**, Include that token only. **Without this policy an
   issued token passes nothing:** the read-back's token half is refused by Access, and
   step 2 reads STOP on a correct deploy.

e) Add `admin.openbed.ng` as the Pages project's custom domain. Delete any placeholder
   `admin` DNS record first.

The token goes into the shell only when step 2 runs, and never into a file here.

*Restated 2026-09-25 (R-2026-09-25-112 CN).* Until then this step read: "create the
admin Pages project and `admin.openbed.ng`; add the project's pages.dev hostnames to
the Access application, **both** the production alias and the preview deployments
(R-2026-09-24-89 BQ-2 a); issue the Access service token." That text assumed an Access
application already stood in front of `admin.openbed.ng` from 2026-09-24 (BQ-2). **It
did not.** The founder reports that Zero Trust held no application until 2026-09-25.
Cowork's outside read before setup: `admin.openbed.ng` resolved (proxied) and answered
522 with no Access redirect, and `openbed-admin.pages.dev` answered 522, so nothing was
served. The old text also issued a token with no policy admitting it (CM).

**Step 2 — deploy, and read back, failing half first:** `docs/runbook-admin-deploy.md`
sections 1 and 2. The token is read silently into the environment for the read-back and
removed after it:

```bash
read -rs OPENBED_ACCESS_CLIENT_ID && export OPENBED_ACCESS_CLIENT_ID; read -rs OPENBED_ACCESS_CLIENT_SECRET && export OPENBED_ACCESS_CLIENT_SECRET
```

Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

```bash
bash scripts/readback_admin.sh https://HASH.openbed-admin.pages.dev
unset OPENBED_ACCESS_CLIENT_ID OPENBED_ACCESS_CLIENT_SECRET
```

**`HASH` is a placeholder.** Replace it with the deployment's own label, the one in the
URL the deploy printed, before running the block. Since 2026-09-25 the read-back refuses
a URL still holding `HASH` with `ERROR:` and exit 2, before any request
(R-2026-09-25-113 CO-2). That is never a verdict about the deploy. At H6 the block was
first run unchanged: the HASH-host lines read WRONG, against a deployment that does
not exist, and the run ended in STOP.

**Stop condition:** the last line reads `PASS:`. **Any `step 1` line reading `200` is
STOP**: a host serves the page around Access.

**Step 3 — the secret key's header shape, both halves** (R-2026-09-24-92 BT-3, as
reshaped by R-2026-09-24-97 BY-2 b). The provisioning script sends the `sb_secret_` key as
both `apikey` and `Authorization: Bearer`. This reads that exact shape against hosted
Auth with a request that **creates nothing**: a list of at most one user. It prints the
HTTP status ONLY. **The body carries a real user record, so it goes to `/dev/null`**, and
the key goes to curl on its standard input, never on its command line:

```bash
read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
printf 'apikey: %s\nAuthorization: Bearer %s\n' "$SUPABASE_SERVICE_ROLE_KEY" "$SUPABASE_SERVICE_ROLE_KEY" | curl -o /dev/null -s --max-time 12 -w "real key: HTTP %{http_code}\n" -H @- "https://klrlpxysjsjpdkeqdhvl.supabase.co/auth/v1/admin/users?per_page=1"
printf 'apikey: %sx\nAuthorization: Bearer %sx\n' "$SUPABASE_SERVICE_ROLE_KEY" "$SUPABASE_SERVICE_ROLE_KEY" | curl -o /dev/null -s --max-time 12 -w "wrong key: HTTP %{http_code}\n" -H @- "https://klrlpxysjsjpdkeqdhvl.supabase.co/auth/v1/admin/users?per_page=1"
unset SUPABASE_SERVICE_ROLE_KEY
```

The wrong key is the real one with one character appended, so no key value is written here.

**`-o /dev/null` comes first in both commands** (R-2026-09-25-113 CO-2). At H6 the
founder's paste read `--max-time 12-o /dev/null`, with a space lost. No body appeared
that time, but a mangled `--max-time` must never be able to displace the one flag that
keeps a real user record off the screen. *Restated 2026-09-25.* Until then both
commands read `curl -s --max-time 12 -o /dev/null -w …`.

- **PASS:** `real key: HTTP 200` and `wrong key: HTTP 401`.
- **`real key` reading 401 or 403 is a STOP.** It is never a retry by hand with another
  header shape. The provisioning script's shape does not work on hosted, and step 5
  would fail on it. Report it.
- **`wrong key` reading anything but 401:** the probe's own control failed, so the real
  half proves nothing either. STOP and report.

**Step 4 — the widened grant sweep, failing half first:** section 6, "The WIDENED grant
sweep — run once when Bundle 3 lands". Both halves, in one sitting. **It has never run
on hosted** (the PR 3.4b-app C design report, section 0 item 3). Record its result
under that heading, with the date and the project ref.

**Step 5 — the operator bootstrap.** The script's `PLATFORM_ADMIN` path (-71 C), through
022's gates. The host check refuses a pair that does not name `--project-ref`'s
project. The script reaches the database itself (postgres.js, not `psql`), so this
block needs no PATH line:

```bash
read -r OPERATOR_EMAIL; read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

```bash
SUPABASE_API_URL=https://klrlpxysjsjpdkeqdhvl.supabase.co node scripts/provision_ward_account.mjs --role PLATFORM_ADMIN --email "$OPERATOR_EMAIL" --project-ref klrlpxysjsjpdkeqdhvl
unset SUPABASE_SERVICE_ROLE_KEY DATABASE_URL OPERATOR_EMAIL
```

The first line waits for **the operator's sign-in address**: type it and press Enter.
It is not written in this file or anywhere in the repository. The next two wait
silently for the key and the connection string.

- **PASS:** `provisioned PLATFORM_ADMIN … (the operator)`, then `auth user: created,
  confirmed`.
- **A re-run** prints `an operator account already exists: nothing was done, and no
  Auth call was made`. That is not a failure.
- **STOP on any `REFUSED` line**, and above all on `OPERATOR_ALREADY_EXISTS`: a second
  operator needs its own ruling (BD-2 1).

**The count read-back**, which must read `1`:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -tAc "select count(*) from app.ward_account where role = 'PLATFORM_ADMIN' and is_active"
unset DATABASE_URL
```

**Step 6 — the sign-in link, read back before it is opened** (R-2026-09-24-88 BP-7):
1. The operator opens `admin.openbed.ng` and passes Access first.
2. They request a link for the operator's sign-in address.
3. From the email, they copy the link without opening it, and pipe it in:

```bash
pbpaste | node scripts/readback_signin_link.mjs --mode admin --project-ref klrlpxysjsjpdkeqdhvl
```

**How to copy the link's address without opening it** (R-2026-09-25-113 CO-2). The
email comes through Proton (sender `support@openbed.ng`):
- **In a browser (mail.proton.me):** right-click the sign-in link and choose **Copy
  Link** (Safari) or **Copy link address** (Chrome, Firefox).
- **In the Proton desktop app:** open the same message at mail.proton.me in a browser
  instead, and copy it there.
- **Fallback:** open the message's source (the "View headers" / message source view)
  and copy the `https://…/auth/v1/verify?…` address from it.

**`STOP: the input is not an https link` means the COPY is wrong, not the link.** The
clipboard holds something else. At H6 it held the terminal command itself, 42
characters. Copy the address again and re-run the command. No new link is needed, and
the frequency window does not apply, because nothing was requested.

**Since W3 the link goes through the Worker** (R-2026-09-30-177 FA-2 d; R-2026-09-22-55 C,
option T1). The expected host is `api.openbed.ng`, the path `/auth/v1/verify`, with one
non-empty `token`, one `type` equal to `magiclink`, and `redirect_to` exactly the target.
A link still on `<ref>.supabase.co` reads `STOP: the link still points at the Supabase host
<ref>.supabase.co: the templates are not switched`, which means the Magic Link template in
the dashboard still holds Supabase's default, or was rolled back. `--project-ref` is kept
for exactly that message. *Restated 2026-10-01 (R-2026-09-30-177 FA-2 d): until then this
step expected the project's own Auth host and PASS read "this project's Auth link".*

**PASS:** `PASS: the link goes through api.openbed.ng, and redirect_to is exactly https://admin.openbed.ng/`.
Anything else is STOP. **Do not open that link.**

**Step 7 — the sign-in order behind Access, both orders** (R-2026-09-24-89 BQ-2 c). Wait
out the frequency window (12.1) before each new request.
1. **With an Access session held:** open `admin.openbed.ng`, pass Access, request a link,
   open it in the same browser. Record whether the register loads.
2. **Without one:** in a fresh private window, request a link after passing Access. Then
   open the link in a second fresh private window that holds no Access session. Record
   whether the fragment survived Access's login bounce and the register loaded, or the
   page came back signed out.

Record both results in `docs/runbook-admin-deploy.md` section 4, with the date,
replacing its **[unverified]** paragraph.

**Step 8 — the register loads, empty.** Signed in, the admin app shows **Facilities**,
with "No facility exists yet." **No facility or ward login may be created on hosted
until step 4b reads CLOSED on every row** (the -45 gate). *Since 2026-09-25 step 4b
reads CLOSED on every row (R-2026-09-25-115). Facility and ward logins now wait on the
one remaining hosted gate, CJ-2, and on every open item with the trigger "before
facility one" (section 12.4 step 1, R-2026-09-25-116).*
*Restated 2026-09-30 (R-2026-09-30-174 EX-3): CJ-2 is CLOSED, so facility and ward logins
now wait only on the open items at 12.4 step 1 with the trigger "before facility one".*

- [x] H6: preconditions 1-7 read; steps 1-8 as above (date, Cowork's reading of each step)
  - **On 2026-09-25, all eight steps read as they must, and the admin app is LIVE**
    (R-2026-09-25-113). All commands ran from the deploy checkout at
    `5786626a100c3f05e9aa42eb3bc0907b04b43959`. Cowork read back each step from the
    founder's terminal and from outside. Preconditions 1-7 were all met on hosted,
    as recorded in R-2026-09-25-105 to -110.
  - **Step 1.**
    - `wrangler`: "Successfully created the 'openbed-admin' project."
    - Founder-reported: the application "OpenBed admin" with the three hostnames,
      GitHub login only, and the policies "Founder" (Allow) and Service Auth
      (`openbed-admin-readback`). The existing `admin` DNS record was kept, not
      deleted. Step 2's `admin.openbed.ng commit` reading proves the host serves this
      project.
    - Cowork's outside read: `admin.openbed.ng/`, `admin.openbed.ng/version.json`,
      `openbed-admin.pages.dev/` and `abc123.openbed-admin.pages.dev/` each answered
      302 to `https://openbedng.cloudflareaccess.com/cdn-cgi/access/login/<host>`. The
      Access login page offers GitHub only.
  - **Step 2.**
    - `bash scripts/deploy_pages.sh --branch main admin`: stamp `5786626`, clean; 5
      files plus `_headers`; deployment `https://c8fc4bf8.openbed-admin.pages.dev`.
    - The first read-back ran against the literal `https://HASH.openbed-admin.pages.dev`,
      the placeholder pasted unchanged. Step 1's six lines read ok (302), and step 2's
      `admin.openbed.ng commit` read ok. The HASH-host lines read WRONG, because no such
      deployment exists. STOP: correct, and not about the deploy. The script now
      refuses `HASH` itself (CO-2).
    - Re-run against `https://c8fc4bf8.openbed-admin.pages.dev`:
      - step 1: all six host lines 302 to Access;
      - step 2: commit `5786626`, dirty false, `admin.openbed.ng` commit `5786626`;
        CSP `default-src 'self'; connect-src 'self' https://api.openbed.ng http://127.0.0.1:54321; script-src 'self'; style-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'`,
        referrer-policy `no-referrer`, x-content-type-options `nosniff`; 1 bundle
        (`assets/index-C6J4gRcB.js`), 1 publishable key;
      - step 3: live half 200 `{"external":…`, dead half 401 `Invalid API key`,
        operator call 401 `forwarded`.
      - **PASS.**
  - **Step 3.** `real key: HTTP 200`, `wrong key: HTTP 401`. **PASS.** The founder's
    paste showed `--max-time 12-o /dev/null`, with a space missing. No body appeared.
    The flags are reordered (CO-2).
  - **Step 4.** The WIDENED grant sweep, both halves in one sitting. **PASS.** The
    reading is recorded under section 6's heading.
  - **Step 5.**
    - `provision_ward_account.mjs --role PLATFORM_ADMIN --project-ref klrlpxysjsjpdkeqdhvl`:
      "provisioned PLATFORM_ADMIN [the operator's sign-in address] -> account
      `4459e348-098a-4e2f-89e4-fec261c1e58e` (the operator)", then "auth user: created,
      confirmed". No `REFUSED`.
    - The count read-back: `1`.
    - **PASS.**
    - The script printed the address in full, so it is masked here (CO-3; see 12.4
      step 5).
  - **Step 6.**
    - The first attempt read "STOP: the input is not an https link, and no verdict was
      reached": the clipboard held the terminal command, 42 characters.
    - Re-copied, it read:
      - `link (token redacted): https://klrlpxysjsjpdkeqdhvl.supabase.co/auth/v1/verify?token=<redacted>&type=magiclink&redirect_to=https://admin.openbed.ng/`;
      - `redirect_to` as sent, and decoded: both `https://admin.openbed.ng/`.
    - **PASS.** This was the first real email through custom SMTP (Proton, sender
      `support@openbed.ng`). It closes section 9's H3 `redirect_to` reading.
    - *Restated 2026-10-01 (R-2026-09-30-177 FA-2 d): the link above was on the project's
      own `*.supabase.co` host, as observed on that date. Since W3 the expected host is
      `api.openbed.ng` and the PASS line is the one in step 6 above; this reading is kept
      as observed.*
  - **Step 7.** Both orders signed in, and the register loaded. **The fragment
    survives the Access bounce.** Recorded in `docs/runbook-admin-deploy.md` section 4.
  - **Step 8.** "Facilities", "Reload", "New facility", "No facility exists yet."
    **PASS.**

### 12.4 Creating a facility

**BLOCKED** (R-2026-09-25-116 CR-1), by two things. Both are listed at step 1:
- **the one remaining HOSTED gate, the email provider's processor agreement**
  (R-2026-09-25-108 CJ-2). Proton's s.29 written processor agreement, the s.41
  transfer basis and retention are not yet approved. They are tracked in the founder's
  paperwork register, outside this repository. Until they are approved, no hospital or
  ward address is sent a link;
- **every open item in the decision record whose trigger is "before facility one"**,
  whether it is on hosted or not.

*Restated 2026-09-30 (R-2026-09-30-174 EX-3).* The first of those two things is CLOSED: the
processor agreement, CJ-2, is ticked at step 1. This section is still BLOCKED by the second.

**The -45 gate is clear since 2026-09-25:** step 4b reads CLOSED on every row, now that
the backup restore drill has passed.

*Restated 2026-09-25 (R-2026-09-25-115).* Until then this read: "**BLOCKED, by two
gates, both open on 2026-09-25** (R-2026-09-25-113 CO-1). Either one alone stops this
section: (a) The -45 gate. Step 4b must read CLOSED on every row. Its row 5, the backup
restore drill, has never been run. (b) The email provider's processor agreement …"

**This is new.** No facility-creation step existed before PR 3.4b-app C (-45 B). It
replaces the plan in the Bundle 3 operator-path kickoff, held outside this repository,
line 173, whose `agreement_accepted_at` line that kickoff already marks superseded at
line 190: 021 removed that column. The agreement and the contact are now recorded
through the admin app.

1. **The stop conditions first.**
   - **Step 4b** reads CLOSED on every row, since 2026-09-25 (R-2026-09-25-115).
     **Read its count check and record the reading here.** For facility one it reads
     `0|0`. For a later facility, it records the counts and stops nothing (step 4b,
     R-2026-09-25-116 CR-2).
   - **Every box below must be ticked**, each with the ruling that closes it. **Until
     then, this step STOPS here.**

   **Open before facility one** (R-2026-09-25-116 CR-1 b). This list was compiled on
   2026-09-25 by searching
   the decision record (held outside this repository) for "before facility
   one" and its variants ("for facility one", "facility one", "first facility",
   "onboarding blocker", "before go-live", "before launch"), and reading each hit in
   context. *The last two were searched but missing from this list until R-2026-09-25-117
   CS-5 added them.* An item is ticked only by a
   ruling that closes it. **None is closed here.**

   - [x] **The email provider's processor agreement:** s.29 agreement, s.41 transfer
     basis, retention. **The one remaining hosted gate.** (R-2026-09-25-108 CJ-2)
     **CLOSED 2026-09-30 (R-2026-09-30-174 EX-3).** All three conditions are met: the s.29
     written agreement and the s.41 transfer basis, approved by the founder on 2026-09-29
     (paperwork register rows 1 to 4), and mail retention, by the Proton Sieve filter the
     founder saved and tested on 2026-09-30. The evidence is the founder's processor pack,
     section 3, which is outside this repository: it was reported to Cowork and is
     accepted as reported here, not read.
   - [x] The production CSP names no local origin: admin AND the ward console, whose
     `connect-src` both carried `http://127.0.0.1:54321`. (R-2026-09-25-113 CO-3; built
     by R-2026-09-25-117 CS-2.) **Closes only when** the founder has redeployed admin
     AND the ward console from the merged `main`, and each read-back reads the new CSP as
     PASS: section 5 of `docs/runbook-admin-deploy.md` and of
     `docs/runbook-ward-console-deploy.md`. The merge alone does not close it.
     **CLOSED on 2026-09-25** (R-2026-09-25-119 CU-6):
     - both redeployed from `dd59c7f`: admin `https://4fc4ffd3.openbed-admin.pages.dev`,
       and the ward console `https://20de9ab4.openbed-ward-console.pages.dev`;
     - both read-backs PASS, each CSP reading `connect-src 'self' https://api.openbed.ng`;
     - both browser checks were clean once Cloudflare Web Analytics was switched off
       (CU-4 a).
   - [x] `scripts/provision_ward_account.mjs` never prints a full address; it shows the
     first character, "…", and the domain. (R-2026-09-25-113 CO-3; built by
     R-2026-09-25-117 CS-3.) **Closes on the merge of the pull request that lands
     R-2026-09-25-117,** because the script runs from the checkout. Tick it with that
     merge's commit. **CLOSED on 2026-09-25** by the merge of #84,
     `dd59c7fac5de26137150f9c940dfed4074c4abda` (R-2026-09-25-118 CT-3,
     R-2026-09-25-119 CU-6).
   - [x] The clinicians confirm the freshness thresholds AND the public wording, which
     removes the PROVISIONAL label. (R-2026-09-23-67 A7, extended by R-2026-09-23-68
     C3)
     The list includes the ward console's three control labels: "Fewer beds" (−), "More
     beds" (+) and "Beds" (the count field), which the clinicians confirm or change
     (R-2026-09-26-133 DI-3).
     **It also includes, since R-2026-10-02-FF (-182), the five sentences W4 adds:**
     (1) "Too many sign-in links were asked for from this network just now. Wait one minute,
     then ask again." (the Worker limited a request for a link; admin keeps the same words);
     (2) "Your sign-in could not be renewed just now, so this update was not published. Your
     sign-in is kept. Wait one minute, then tap Publish again."; (3) "This update may not have
     been sent: the connection to OpenBed failed. Check this handset is online, then tap
     Publish again. It will not be counted twice. Your sign-in is kept."; (4) "Your sign-in
     could not be renewed just now, so the handover list was not loaded. Your sign-in is kept.
     Wait one minute, then tap Try again."; and (5) "The handover list did not load: the
     connection to OpenBed failed. Check this handset is online, then tap Try again. Your
     sign-in is kept." Admin's "Your sign-in could not be renewed just now. Your sign-in is
     kept. Wait one minute, then try again." is the operator's, and its "Try again" button.
     *Restated 2026-10-03 (R-2026-10-02-FG FG-4 a, -183): sentences (2), (3) and (5) read, until
     then, "...so this update was not sent...", "This update was not sent: this handset could not
     reach OpenBed. Check it is online, then tap Publish again. Your sign-in is kept." and "The
     handover list was not loaded: this handset could not reach OpenBed. Check it is online, then
     tap Try again. Your sign-in is kept." Each was false on a path that reaches it: a lost
     answer, a body that failed to read, and a kept token's 401. No test holds this list; the
     report reads it back.* **And the ward console's sentences that say "Reload the page"** (the
     "Something went wrong", "This ward's record could not be read", "The ward list could not
     be read", "The update could not be read" and "The update was incomplete" sentences),
     **which end the sign-in, because the session is held in memory only**, so a ward who
     follows one needs a new emailed link from a pool the whole project shares. A reload is
     still the right remedy for a broken row; what is wrong is that the sentence does not say
     what it costs. The finding is the clinicians' to word.
     *Restated 2026-10-04 (R-2026-09-30-188 FL-2): the text above is this box's text until
     then, kept as written.* **Stated by the founder, relayed by Cowork:** the Medical Advisor
     confirmed, on 3 October 2026, and the public wording is unchanged. Asked whether that
     covered the sentences added since the thresholds were first set (the ward console's
     "Reload the page" sentences and W4's five), the answer was "medical advisor fine with
     everything". **The figures** 30 minutes, 2 hours and 12 hours, with the banner at 3
     minutes, were those in Cowork's own question, and each was **READ in the code** on
     2026-10-04: `packages/fixtures/snapshot-shape.json`, used by
     `packages/snapshot/src/freshness.ts`. The lower edge is strict, so an age of exactly 30
     minutes is ageing, exactly 2 hours is stale and exactly 12 hours is unknown; **that
     boundary behaviour is READ from code, not clinician-stated.** **The folded row.** The
     register's row "Gate 2's 60-second clause could be revisited" was subsumed by this box
     (its threshold confirmation includes that clause, R-2026-09-26-122 CX-3); it closes
     with this box, under CX-3, and both A7 rows leave the register in the same commit.
     **What this does not claim:** Cowork has not read the clinician's own record; no name
     is recorded; the confirmation of the thresholds rests on "fine with everything"
     (INFERRED), the values having been checked against the code; and this box says
     "clinicians" while the confirmation is one person's, the Medical Advisor's. **Not
     edited, to be updated at the next touch of those files:** the PROVISIONAL status lines
     and comments in `packages/fixtures/snapshot-shape.json`, `packages/labels/public-labels.json`,
     `packages/labels/ward-labels.json`, `packages/snapshot/src/freshness.ts`,
     `apps/public-dashboard/src/age-view.ts` and `apps/ward-console/src/main.ts`, and the
     PROVISIONAL status pin in `tests/compliance/freshness_bands.test.ts`.
     **CLOSED 2026-10-04 (R-2026-09-30-188 FL-2).**
   - [x] Each facility's public number is answered 24/7 by someone who can confirm bed
     status, with a test call. (R-2026-09-23-66 C4)
     *Restated 2026-10-04 (R-2026-09-30-188 FL-3): until then this box was open and read as
     the two lines above.* **Ruled by the founder on 2026-10-04:** "before each facility is
     publicly listed". It is a TRIGGER row in the decision record's register, and it recurs
     at every facility, facility one included. **A TRIGGER row does not block facility one,
     so the block is the step "Before step 7: at each listing" below,** which asks for the
     test call before the facility is listed.
     **CLOSED 2026-10-04 (R-2026-09-30-188 FL-3).**
   - [x] A staffed phone or WhatsApp line for wards, with honest hours, in the facility
     agreement and the onboarding pack. The ward-facing support address is the interim contact.
     This also carries -66's "an operator contact number". (R-2026-09-23-67 B3)
     **CLOSED 2026-10-05 (R-2026-09-30-194 FR-1).** The founder ruled this closed on 2026-10-05,
     the Board having confirmed its resolutions the same day (the founder's word). The gate is
     met: the ward line is recorded (WhatsApp only, Monday to Friday, 09:00 to 15:00 Lagos time,
     email support outside those hours) in the agreement's Schedule 1 part B and the joining
     pack. **NOT CLAIMED:** that the line has been called or tested by anyone but the founder;
     that any facility has signed (facility one has signed nothing).
   - [x] Where the magic-link emails point: the verify link is on `*.supabase.co`, and
     the custom-domain decision is needed. (R-2026-09-22-55 C)
     **CLOSED 2026-10-01 (R-2026-09-30-180 FD-4 c).** On the Worker runbook's step c: both
     templates switched (the dashboard's bodies read back equal to the tracked bodies, the
     subjects unchanged), `readback_signin_link.mjs --mode admin` PASS on a real operator
     link, the operator signed in and reached the register at `admin.openbed.ng`, and
     Cowork's edge-log read showed the two link requests and the two link opens, all
     arriving from Cloudflare. The readings are in -180. *Restated 2026-10-01: until then
     this box read:* "**Built 2026-10-01 (R-2026-09-30-177 FA-2), not closed.** The founder
     declined the custom domain, so option T1: the two templates in
     `docs/auth-email-templates/` link to `api.openbed.ng`, and `GET /auth/v1/verify` is
     forwarded by the Worker. It closes on the hosted steps in the Worker runbook (step c's
     PASS, and the sign-in)."
   - [x] The sensor bundle, sequenced after Bundle 3 and before facility one.
     (R-2026-09-22-54 B)
     **CLOSED 2026-09-30 (R-2026-09-30-177 FA-5 d).** The sensor shipped as W1 and W2 and
     is read by `docs/runbook-sensor.md`; the drill's alert arrived on 2026-09-30 at 20:59Z,
     by email and by phone push (R-2026-09-30-175). *Restated 2026-10-01: until then this
     box read "The sensor bundle, sequenced after Bundle 3 and before facility one. Not
     started."*
   - [x] `snapshot_stale` seen on hosted: a drill records when it first appeared
     (R-2026-09-30-177 FA-5 e)
     **CLOSED 2026-10-04 (R-2026-09-30-186 FJ-1 d).** On the second drill, run by the founder on
     2026-10-03 and recorded in `docs/runbook-sensor.md`'s second drill record (the Worker
     runbook's W3 hosted step e): `snapshot_stale` read live on hosted at 23:07:07Z with
     `snapshot_age_s` 188, in a body whose `checked_at` is the database's clock at the probe;
     both alerts, on the phone and by email, arrived at 23:06Z; and the restore read-back read
     five rows, all `t`. **What this does not claim:** when `job_inactive` first showed (NOT
     OBSERVED: the founder did not note it), and that the first alert was raised by the job arm
     (INFERRED, from its coming before `snapshot_stale` showed; no body from before 23:07Z was
     read). *Restated 2026-10-04: until then this box read:* "The 2026-09-30 drill restored the
     job once both alerts had arrived and did not note when `job_inactive` or `snapshot_stale`
     first showed; by the timings `snapshot_stale` was showing from about 20:57:30Z, which is
     inference, not a reading. It closes on the re-run of the drill (the Worker runbook's W3
     hosted step e) with both times recorded."
   - [x] The NDPA sub-processor scope cell for Cloudflare, completed by DL-6 a in
     the processor-obligations table. (R-2026-09-19-23 D2, made a facility-one item by
     R-2026-09-22-56 A9)
     **CLOSED 2026-09-30 (R-2026-09-30-174 EX-3).** The scope text landed as DL-6 a, and the
     founder approved paperwork register row 3 on 2026-09-29 (accepted as reported).
   - [x] The proxy's surface: methods, services reached, websocket upgrades,
     `Location` under `redirect: "manual"`, and CORS. (R-2026-09-19-23 D3, by
     R-2026-09-22-56 A9)
     **CLOSED 2026-10-01 (R-2026-09-30-180 FD-4 a).** Probes 5, 5b, 6 and 7 read PASS on
     hosted: the websocket upgrade is refused on `/realtime/v1/websocket` and on listed
     `GET /auth/v1/settings` (404, the Worker's own body), `/storage/v1/object/public/probe`
     is refused, and `GET /auth/v1/verify` answers 303, forwarded, with its `Location` on
     exactly the admin origin (probe 7's first hosted reading). *Restated 2026-10-01: until
     then this box read:* "**Built 2026-10-01 (R-2026-09-30-177 FA-1), not closed.** The
     surface is the Worker runbook's section 5, and probes 5, 5b, 6 and 7 read it on
     hosted; it closes on those."
   - [x] Attribution: which client address Supabase sees. (R-2026-09-19-23 D4, by
     R-2026-09-22-56 A9)
     **CLOSED 2026-10-01 (R-2026-09-30-180 FD-4 b).** On the Worker runbook's step a
     (Supabase's per-IP limits raised, each read back after a reload); the one-connection
     limits read (6 forwarded, which is the limit of 5 plus one from eventual consistency,
     then 9 answered `limited`); `limits_bound` all true in the Worker's stamp; and
     Cowork's attribution reads of 2026-09-30 and 2026-10-01 (every request through the
     Worker reaches Supabase from one Cloudflare address). **What this does not claim:**
     the edge limits slow a careless or naive flood and do not bound a deliberate one
     (FD-2); Supabase's raised per-IP limits and the register's distributed-drain TRIGGER
     are the backstop. *Restated 2026-10-01: until then this box read:* "**Read
     2026-09-30, built 2026-10-01, not closed (R-2026-09-30-177 FA-3).** Every request
     through the Worker reached Supabase from one Cloudflare address, so every ward shares
     one per-IP bucket; the edge limits bound each client. It closes on the Worker
     runbook's hosted steps a and b and Cowork's attribution read."
   - [x] Availability of the proxy on the clinical path. (R-2026-09-19-23 D5, by
     R-2026-09-22-56 A9)
     **CLOSED 2026-10-03 (R-2026-10-03-FH FH-2, -184).** On the Worker runbook's "W4 hosted steps",
     run by the founder on 2026-10-03 at 87aa410 and read PASS by Cowork: (a) the ward console and then
     the admin app redeployed, `readback_ward_console.sh` PASS (it expects the direct origin in
     `connect-src`) and `readback_admin.sh` PASS (it does not); (b) the Worker redeployed, then
     `readback_worker.sh` whole PASS, probe 8 read 200, `forwarded`, with `disable_signup` found, and
     probe 4 PASS by Cowork; (c) the second UptimeRobot monitor created and reading green, the founder's
     screenshot being the reading. The local proof is
     `tests/db/ward_console_fallback_acceptance.test.ts`, green in CI on 87aa410 (push run
     37115451672, FF-4 f). The readings are in the Worker runbook's W4 run paragraph and box. **What this
     does not claim:** that the fallback works on hosted with a real ward login. No hosted step took the
     Worker away, no ward login exists on hosted (DY-2), and production was not broken to prove a
     fallback; that proof is the local test. *Restated 2026-10-03: until then this box read:*
     "**Built in R-2026-10-02-FF (-182); closes on its hosted steps** (the Worker runbook's "W4
     hosted steps"), read back together with the local proof, which is
     `tests/db/ward_console_fallback_acceptance.test.ts`: (a) the ward console and then the admin
     app redeployed at the merge commit, `readback_ward_console.sh` PASS (it now expects the direct
     origin in `connect-src`) and `readback_admin.sh` PASS (it still does not); (b) the Worker
     redeployed at the merge commit, then `readback_worker.sh` whole, probe 8 included, and probe 4
     by Cowork; (c) the second UptimeRobot monitor created and reading green within 10 minutes, the
     founder's screenshot being the reading. **No hosted step takes the Worker away**: no ward
     login exists on hosted (DY-2), and production is not broken to prove a fallback. The box stays
     open until those are read."
   - [x] Discoverability at facility one: `robots.txt` disallows everything today, and
     the `noindex` decision. (R-2026-09-20-36 A5, with R-2026-09-20-27 C5)
     **Found on 2026-09-25, and still OPEN** (R-2026-09-25-119 CU-4 b): Cloudflare's
     zone-wide *managed robots.txt* prepended its own block to ours on `openbed.ng`
     only. That block was a `User-agent: *` group with `Allow: /` and Content Signals.
     With two `User-agent: *` groups, `Allow: /` and `Disallow: /` match equally, and
     under RFC 9309 the allow wins. So crawlers were told they MAY crawl `openbed.ng`,
     which defeats R-2026-09-20-29 F on the host that matters. The founder switched it
     off on 2026-09-25, and the served file now equals the tracked one byte for byte on
     both hosts. `scripts/readback_pages.sh` compares both (read-back 7). The `noindex`
     decision is still the founder's, so the box stays open.
     *Restated 2026-10-04 (R-2026-09-30-188 FL-5): the paragraph above is this box's text until
     then, kept as written.* **The founder's decision, 2026-10-04:** openbed.ng "must be
     searchable once we are fully live and have a facility onboarded", and he is "happy with
     this for now" to index only the home and how-it-works pages and noindex anything
     facility- or ward-scoped. Cowork's gloss: "fully live and have a facility onboarded"
     means facility one is publicly listed. **This records a decision only.** The search
     block sits in the meta tags of `apps/public-dashboard/index.html` and
     `apps/public-dashboard/privacy.html`, the `robots.txt` Disallow in
     `apps/public-dashboard/public/robots.txt` and its two pins, the X-Robots-Tag in
     `packages/snapshot/src/serve.ts`, and a Cloudflare header with no source in this
     repository; it is not a go-live setting. It is now a TRIGGER row, "when facility one is
     publicly listed", and the step after step 8 below names it. No how-it-works page exists
     in this repository; that page and the edit that ends the block are a letter Cowork
     writes after this change merges.
     **CLOSED 2026-10-04 (R-2026-09-30-188 FL-5).**
   - [x] The design pass: the OpenBed design system applied to the public dashboard, the
     ward console and admin; each deployed from merged `main`, read back PASS,
     browser-checked at 360 px and desktop widths, and the look approved by the founder
     in the browser. (R-2026-09-26-121 CW-1) **Closes only when** all three apps are
     deployed and the founder approves. A merge alone does not close it.
     **Progress, 2026-09-26 (R-2026-09-26-129 DE-1): the public dashboard's part is DONE.**
     It was deployed from `5be63d4` (`https://f56ae2af.openbed-public-dashboard.pages.dev`),
     `readback_pages.sh` read PASS, and the founder checked it in the browser and approved
     the look. The ward console (D2) and admin (D3) remain, so the box stays open.
     **Progress, 2026-09-27 (R-2026-09-27-139 DO-1 e): the ward console's part is DONE.**
     It was deployed from `3623d2b` (`https://f6429a29.openbed-ward-console.pages.dev`),
     `readback_ward_console.sh` read PASS, and the founder checked it on a phone at
     `app.openbed.ng` and approved the look. Admin (D3) remains, so the box stays open.
     **CLOSED 2026-09-27 (R-2026-09-27-142 DR-2): all three apps are deployed, read back
     PASS and approved by the founder in the browser.** D1, the public dashboard: `5be63d4`
     (`f56ae2af`), then `963e53f5` at `3623d2b`. D2, the ward console: `f6429a29` at
     `3623d2b`. D3, admin: `0651ec07` at `ba12ceb`, `readback_admin.sh` PASS with the
     favicon on both hosts and a self-hosted font, and the founder's desktop and phone
     checks. The facility view had not yet been seen on hosted, because the hosted register
     is empty; its first sight is step 2a below.
   - [x] Privacy notice 1.1 deployed and read back (readback_pages.sh PASS with 'Version
     1.1' on both hosts), before the first facility-level login is provisioned.
     (R-2026-09-28-155 EE-4) The founder's hosted run 3 ticks it: before the deploy, the
     new readback_pages.sh against the deployment still serving 1.0 must read WRONG on
     "privacy version" on both hosts and end in STOP (R-2026-09-28-156 EF-3); after it,
     the read-back of the new deployment must PASS.
     **CLOSED 2026-09-28 (R-2026-09-28-158 EH-2): hosted run 3, the founder's.** From the
     deploy checkout at `8aca82b`, the new readback_pages.sh against `2633ccc0` (still on
     1.0) read STOP, WRONG on "privacy version" on both hosts and on read-back 4's commit.
     The public dashboard was then deployed as `3f0e1e17`
     (`https://3f0e1e17.openbed-public-dashboard.pages.dev`), and its read-back read PASS
     with Version 1.1 on both hosts. The founder's browser shows "Version 1.1" at
     openbed.ng/privacy. No facility-level login existed before this box closed.
   - [x] The founder's launch paperwork register reads Approved on every item. The
     register is outside this repository. (R-2026-09-26-121 CW-2) It does not replace
     the first box above. Its transfer memo covers the notice's transfer sentence for
     Cloudflare, whose basis for transfers out of Nigeria is the founder's transfer pack
     (R-2026-09-27-138 DN-2).
     **CLOSED 2026-10-08 (R-2026-09-30-215 GN).** The founder approved the register's row 13 on
     2026-10-08, on the basis that counsel's C4 applies only before the FIRST PUBLIC hospital
     signs, and facility one is private; the register therefore reads 14 of 14 Approved.
     *Evidence kind: the founder's ruling and Cowork's reading of the register, relayed to me;
     the register is outside this repository, so nothing here can verify it.* DN-2's row,
     which named this same box, leaves the deferred-items register with it, and the register's
     BOX count reads 0 (recounted in the decision record).
   - [x] The facility agreement grants the facility's permission to publish its live
     capacity (Blocks facility-one onboarding, B1): the clause is drafted, is in the
     agreement version the facility accepts, and is approved by the founder. It is
     drafted as part of the founder's paperwork register item 8. (B1, recorded
     2026-09-14; made a box by R-2026-09-26-122 CX-1) *The item number is Cowork's
     statement about a register outside this repository.*
     **CLOSED 2026-10-05 (R-2026-09-30-194 FR-1).** The founder ruled this closed on 2026-10-05,
     the Board having confirmed its resolutions the same day (the founder's word). The gate is
     met: the revised agreement is adopted and the contact part of its Schedule 1 is filled.
     **NOT CLAIMED:** that any facility has signed (facility one has signed nothing).

   *Added 2026-09-26 (R-2026-09-26-121 CW-1, CW-2):* the last two boxes. Since then
   every deferral in the decision record names exactly one gate, BOX, TRIGGER or VERSION,
   and its section "Deferred items — this record is where the list lives" holds them
   all. **Every unticked box here has a BOX row there, and every BOX row there cites a
   ruling that a box here carries.** `tests/compliance/deferred_items.test.ts` holds the
   two to each other. *Restated 2026-09-26:* the list's head above says "**None is
   closed here.**" That was true when the list was compiled. Boxes 2 and 3 have been
   ticked since R-2026-09-25-119 CU-6, each by the ruling named in it.

   *Added 2026-09-26 (R-2026-09-26-122 CX-1):* the last box, B1's clause, which the
   first compile missed because it never searched for the hyphenated "facility-one". On
   2026-09-26 the checklist holds 16 boxes, 2 ticked. B1's onboarding check is not a box,
   because it cannot run before a ward account exists. It is steps 6 and 9 below.
   *Added 2026-09-27 (R-2026-09-27-142 DR-2):* the design pass's box is ticked, so on
   2026-09-27 the checklist holds 16 boxes, 3 ticked.

   *Added 2026-10-04 (R-2026-09-30-188 FL-2, FL-3, FL-5):* the clinicians' box, C4 and A5 are
   ticked, so the checklist's unticked boxes are B3, CW-2 and CX-1, and the decision record's
   register holds four BOX rows (those three and DN-2, which points at CW-2's box). C4's
   block is now the step before step 7 and A5's is the step after step 8.

   *Added 2026-10-05 (R-2026-09-30-194 FR-1):* B3's box and CX-1's box are ticked, so the
   checklist's only unticked box is CW-2, and the register holds two BOX rows (CW-2 and DN-2,
   which points at CW-2's box).

   *Restated 2026-09-25 (R-2026-09-25-115, then -116).* Until 2026-09-25 this item was
   headed "The -45 stop condition first". It read: "Step 4b must read CLOSED on every
   row, and its count check must read as its stop condition says. **Today step 4b's row
   5, the backup restore, is OPEN, so this step STOPS here.**" #83 then named CJ-2 as
   the only thing left. That was wrong, and -116 CR-1 corrects it.
2. **Create** the facility in the admin app: name, LGA, state, **street address**,
   latitude, longitude, public phone. The street address is **shown publicly** on the
   facility's card (the field says so), so enter it as it should read there: 1 to 200
   characters, on one line. The create is refused without it. The phone is shown in
   international form before it is saved.
   *Restated 2026-10-08 (R-2026-09-30-214 GN): until then this step listed name, LGA, state, latitude,
   longitude and public phone, and the address stayed offline (the founder's position of
   2026-10-07, withdrawn for the address only: the landmark, CAC number and fee class stay
   offline).*

   2a. **Open the facility in admin on desktop and on a phone, and read the Console.**
   PASS: the view reads as the D3 screenshots do, and there is no red line.
   (R-2026-09-27-142 DR-4.) It is lettered, not numbered, so steps 3 to 9 keep the
   numbers other records cite: the hosted register was empty at D3's deploy, so this is
   the facility view's first hosted sight.
   **OWED, 2026-10-08 (R-2026-09-30-215 GN): not done at facility one's hosted run.** The facility was
   entered and listed without this read; it stays open, and it is not ticked anywhere. It has
   no row in the deferred-items register: DR-4 landed it as a lettered step only.
   **Restated 2026-10-10 (R-2026-09-30-218 GQ, Addendum 1, which replaces GQ-5 f; relayed, I read
   nothing hosted).** **Desktop: DONE 2026-10-10,** from the founder's screenshot. The register at
   admin.openbed.ng shows Iduna Specialist Hospital as Listed, with a contact on record, the agreement
   recorded, at least one ward category, and listed yes. It shows one login for the whole facility,
   matching the approved model. The browser console is empty ("No issues"). System status shows all
   five scheduled jobs succeeded, and the public snapshot was generated under a minute earlier.
   **Phone:** the public card and its Directions link were read on the founder's phone. **The admin
   view on a phone is OWED until the founder reports it**, so this step is not ticked as a whole.
   *Until then this step read, from R-2026-09-30-217 GP and then GQ-5 f: "MET, 2026-10-10 ... the
   card and its Directions link work on the founder's phone ... Cowork is asked to confirm which was
   read", and then "Two readings, kept apart ... OWED: the admin Console read, on desktop and on a
   phone". The desktop read is now reported, and only the phone remains.*
3. **Record the contact and the agreement** in the facility's detail view.
   3a. **Record the approved reporting model** in the facility's detail view, from the
   facility's signed Schedule 1, Part A ("Who reports"). Read the box the facility ticked.
   Do not ask the facility, and do not infer it from who is available to sign in. Enter the
   model (one login for the whole facility, or one login per ward), the date the facility
   signed it, and the signer's job title, **never a name**. It needs the agreement recorded
   first. The date cannot be earlier than the date the agreement was accepted, or later than
   today in Lagos. PASS: the facility's line in the register reads "Approved: …" and not "No
   approved reporting model is on file yet." It is lettered, not numbered, so steps 4 to 9
   keep the numbers other records cite (R-2026-09-30-201 GA).

   3b. **OWED here: the public page's outage-and-recovery read-back** (R-2026-09-30-211 GK).
   Read-backs 5b and 5c of `docs/runbook-cloudflare-pages-beds-json.md` were NOT RUN when the
   page that recovers by itself was deployed on 2026-10-07, by the founder's decision, so the
   hosted recovery has not been observed. **Run 5b, then 5c from 5b's end state, in the same
   sitting as step 3a, at facility one's hosted run:** with `*/beds.json` blocked and the
   outage sentence showing, unblock it, do not reload, and the outage sentence must be
   replaced within one poll plus 10 s. Record the wait you observed. PASS is 5c's stop
   condition and FAILED is 5c's FAILED list. It is lettered, not numbered, so steps 4 to 9
   keep the numbers other records cite. **It is not a box at step 1 and it does not stop step
   2:** it is a TRIGGER row in the decision record's deferred-items register, whose gate
   names this step, and this line is where the sitting that runs step 3a will read it. It
   leaves the register, and this line is restated, in the ruling that records the reading.
   **STILL OWED, 2026-10-08 (R-2026-09-30-215 GN): step 3a was done at facility one's hosted run, and 5b
   then 5c were NOT run in that sitting.** Nothing was ticked. Cowork ruled on its review of #132
   that the row is **not marked fired**, and **restated its gate as "before the next public
   dashboard deploy, or before facility two, whichever is first"**; the old gate, "Facility one's
   hosted run reaches 12.4 step 3a", is kept in the row's text. **So the sentence above that says
   the row's gate "names this step" is superseded by that restated gate**, and it is still owed:
   run 5b, then 5c from 5b's end state, before whichever of the two comes first.
   **MET, 2026-10-10 (R-2026-09-30-217 GP): PASS, relayed.** Run on the live page before that
   day's deploy, which is what the restated gate asked for. 5b showed the outage sentence word
   for word, with no facility, ward or count, and with both `beds.json` calls blocked. 5c
   recovered with no reload in **9 s** (the wait observed), showing Iduna's card, its call link
   and three ward lines. The TRIGGER row left the register in that ruling, as this step said
   it would, and the sentences above that name its gate are history.
4. **Add the ward categories**, each with its offering stated. There is no default.
5. **Provision the facility's reporting login, or its ward logins,** with the script.
   *Restated 2026-09-28 (R-2026-09-27-144 DT, Bundle 2): until then this read "Provision
   each ward's login with the script, one ward at a time", and that is now step 5a.*
   *Restated 2026-10-06 (R-2026-09-30-201 GA): until then this step opened by asking the
   facility "Does one nurse in charge know the beds for the whole hospital on each shift?"
   and routed to 5a or 5b by the answer (the model itself is R-2026-09-27-141 DQ-3). The
   model is what the facility APPROVED in its signed Schedule 1, recorded at step 3a. The
   operator provisions that, and the register reconciles the two.*

   **Provision to what step 3a recorded.** The register's reporting line for this facility
   names the approved model. Read it, and then:
   - **One login for the whole facility:** step 5b.
   - **One login per ward:** step 5a, one ward at a time.
   - **The register says no approved reporting model is on file:** stop. Do step 3a first.
     `app.provision_begin` refuses any reporting login at a facility with no approval, and
     any login that contradicts the latest one: `REPORTING_MODEL_NOT_APPROVED`, before an
     invite opens and before any Auth call.
   - **Never both at one facility:** one reporting source per ward. 026 refuses the second
     kind of login where the first is active, `REPORTING_MODEL_CONFLICT`.

   **Then a precondition (R-2026-09-27-145 DU-4 b), for every kind of login this step
   provisions, a ward's or the facility's.** The deployed ward console must be one that
   reads `my_reporting_wards`. 026 dropped `my_facility_wards`, and a console built
   before it cannot load a ward.
   - **The commit to check is the deploy checkout's HEAD.** It must contain 026 and
     the console's fetch of `rpc/my_reporting_wards`.
   - The ward console read-back, run from that checkout, must then read `PASS`. That
     proves the deployed console was built from that HEAD.
   - **It must print `026 present`, then `1`, then end in `PASS:`.** Anything else:
     stop, redeploy the ward console by `docs/runbook-ward-console-deploy.md` from a
     checkout that passes the first two lines, and read it back again before any login
     is provisioned.

   ```bash
   git cat-file -e HEAD:database/migrations/026_facility_reporter_and_checks.sql && echo "026 present" || echo "STOP: 026 is not in this checkout"
   git show HEAD:apps/ward-console/src/main.ts | grep -c "rpc/my_reporting_wards"
   bash scripts/readback_ward_console.sh https://app.openbed.ng
   ```

   5a. **One login per ward**, one ward at a time. A gate refusal names what is missing
   (the approval of step 3a among it), and no Auth call is made. The connection line waits,
   in order, for the ward's role
   address, the facility id (shown in the admin app), the category code, such as
   `MATERNITY`, and then, silently, the service-role key and the database URL:

   ```bash
   read -r WARD_EMAIL; read -r FACILITY_ID; read -r CATEGORY; read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY; read -rs DATABASE_URL && export DATABASE_URL
   ```

   Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

   ```bash
   SUPABASE_API_URL=https://klrlpxysjsjpdkeqdhvl.supabase.co node scripts/provision_ward_account.mjs --email "$WARD_EMAIL" --facility "$FACILITY_ID" --category "$CATEGORY" --project-ref klrlpxysjsjpdkeqdhvl
   unset SUPABASE_SERVICE_ROLE_KEY DATABASE_URL WARD_EMAIL FACILITY_ID CATEGORY
   ```

   5b. **One login for the whole facility** (R-2026-09-27-144 DT, Bundle 2). There is no
   category: the login publishes for every ward at its facility, and for no other. The
   gates are 5a's (the contact, the agreement and the approved model of step 3a), plus
   `NO_CATEGORY` when the facility has
   no ward yet (add its categories first, step 4) and `REPORTING_MODEL_CONFLICT` when a
   ward login is already active there. The connection line waits, in order, for the
   facility's role address for this login, the facility id, and then, silently, the
   service-role key and the database URL:

   ```bash
   read -r REPORTER_EMAIL; read -r FACILITY_ID; read -rs SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY; read -rs DATABASE_URL && export DATABASE_URL
   ```

   Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

   ```bash
   SUPABASE_API_URL=https://klrlpxysjsjpdkeqdhvl.supabase.co node scripts/provision_ward_account.mjs --role FACILITY_REPORTER --email "$REPORTER_EMAIL" --facility "$FACILITY_ID" --project-ref klrlpxysjsjpdkeqdhvl
   unset SUPABASE_SERVICE_ROLE_KEY DATABASE_URL REPORTER_EMAIL FACILITY_ID
   ```

   **PASS:** a `provisioned FACILITY_REPORTER` line, with the address masked and
   `-> account <id> (the facility login @ <facility id>)`. Keep the id for step 6b.

   **If it prints `REFUSED by app.provision_complete: REPORTING_MODEL_CONFLICT` or
   `REPORTER_ALREADY_EXISTS`** (R-2026-09-27-146 DV-4), another login became active at
   this facility while this run was making the Auth user. The script says which case it is.
   - **"An Auth user now exists … with NO account":** delete that user. In the Supabase
     dashboard, go to Authentication, then Users, open the user with the id it printed,
     and choose Delete user.
   - **"… already holds an account row … do NOT delete it":** leave the user alone.
   - **Either way:** do not re-run the command, and nothing was retried. Read what the
     register says about the facility's approved model and its logins (step 3a), and
     report it.
   - **After `REPORTING_MODEL_CONFLICT`:** The admin app shows each ward without its own
     login as 'Setup incomplete' until a later provisioning run at this facility succeeds.
     That is expected. Record the facility id and report it. (R-2026-09-28-151 EA-3 a)

   **Open item (R-2026-09-25-113 CO-3):** the script prints the full address on its
   `provisioned` line. At H6 step 5 that line carried the operator's sign-in address,
   so a pasted output carries it too (BQ-1). It is to print a masked form instead: the
   first character and the domain. **Trigger: the first ward-account provisioning,
   and before facility one.** Until then, mask the address by hand in anything pasted
   back. *Since R-2026-09-25-117 CS-3 the script masks it itself,* on every line that
   would show it, including text from Auth or the database. That holds from the merge of
   the pull request carrying it. A checkout older than that still prints it, so mask by
   hand there.
6. **B1's check: the first reporting login reads its own history** (B1, recorded
   2026-09-14; R-2026-09-26-122 CX-1 b). Run it once, straight after facility one's first
   reporting login is provisioned in step 5: 6a for a ward's login, 6b for the facility's.
   It reads as that login, inside one transaction that ends in `rollback`, so it changes
   nothing. *Restated 2026-09-28 (R-2026-09-27-144 DT, Bundle 2): until then this read
   "the first ward account reads its own history", with 6a's check alone.*

   6a. **A ward's login.** The connection line waits, in order, for the database URL, the ward's **account id**, and
   its category code. Take the id from step 5's own output (the `-> account <id>` part of
   its `provisioned` line), or from `app.ward_account` by facility and category. **Never
   look it up in `auth.users` by address.** The check prints no address.

   ```bash
   export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL; read -r WARD_USER_ID; read -r CATEGORY
   ```

   Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

   ```bash
   export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "begin; select set_config('request.jwt.claims', json_build_object('sub', '$WARD_USER_ID', 'role', 'authenticated')::text, true) is not null as claims_set; set local role authenticated; select count(*) as history_rows from public.ward_status_history('$CATEGORY'); rollback;"
   unset DATABASE_URL WARD_USER_ID CATEGORY
   ```

   **PASS:** `claims_set` reads `t`, a `history_rows` count comes back (0 is a pass: no
   status has been published yet), and the last line is `ROLLBACK`. **FAIL:** `ERROR:
   NOT_A_MEMBER` or `NOT_AUTHENTICATED`, which are both 42501, or any other error. Stop
   and report it. Observed on the local stack on 2026-09-26: a ward account at its own
   facility read `history_rows 0` and `ROLLBACK`; an id with no account read
   `ERROR:  NOT_A_MEMBER`.

   6b. **The facility's login** (R-2026-09-27-144 DT, Bundle 2). It reads EACH ward's history
   as itself: one row per ward at its facility, read through `public.my_reporting_wards()`,
   the list the ward console shows it. The connection line waits, in order, for the
   database URL and the facility login's **account id**, from step 5b's own output. Never
   look it up in `auth.users` by address.

   ```bash
   export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL; read -r REPORTER_USER_ID
   ```

   Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

   ```bash
   export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "begin; select set_config('request.jwt.claims', json_build_object('sub', '$REPORTER_USER_ID', 'role', 'authenticated')::text, true) is not null as claims_set; set local role authenticated; select r.category, (select count(*) from public.ward_status_history(r.category::text)) as history_rows from public.my_reporting_wards() r order by r.category; rollback;"
   unset DATABASE_URL REPORTER_USER_ID
   ```

   **PASS:** `claims_set` reads `t`; then one row for EVERY ward category the facility
   has, each with a `history_rows` count (0 is a pass); and the last line is `ROLLBACK`.
   **FAIL:** a ward missing from the list, `ERROR: NOT_A_MEMBER` or `NOT_AUTHENTICATED`,
   or any other error. Stop and report it.

   **What this does NOT prove: HTTP reach.** It runs the function's membership check as
   the real account on hosted, but not through PostgREST. The transport is proved by
   `tests/db/rpc_over_http_live.test.ts` locally, where a GoTrue token calls the function
   through PostgREST and reads 200, and by step 5's post-apply probe on hosted.
   **Superseded by reference, not edited:** B1's 2026-09-15 wording, "a real ward session
   reads `ward_status_history` over HTTP and gets 200". That cannot be run on hosted. The
   path is closed at `api.openbed.ng` on purpose: the Worker's allow-list does not
   forward it, and no app calls it. The allow-list is not widened for a check. The real
   path is checked end to end at step 9.
**After step 6: the register's reporting line (R-2026-09-30-201 GA).** Once the last login
   this facility needs is provisioned, read its line in the admin register. **It must read
   "Logins match the approved model: …"**, which is the state MATCHES. "Approved: …. Not set
   up yet." after the last intended login means a login is missing: provision it. "Logins
   do not match the approved model. Approved: …. Active: …." means STOP: do not list the
   facility, and report it. This is unnumbered so that steps 7 to 9 keep the numbers other
   records cite.
**Before step 7: at each listing.** Before this facility is publicly listed: confirm its
   public number is answered 24/7, with a test call (R-2026-09-23-66 C4, R-2026-09-30-188
   FL-3). This is unnumbered so that steps 7 to 9 keep the numbers other records cite.
7. **List** the facility in the admin app. The List button is enabled only once the
   contact, the agreement and a category exist. The database refuses it otherwise
   (021:273-285).
8. **Read back `/beds.json`:** the facility appears within the snapshot's regeneration
   interval. Use `bash scripts/readback_pages.sh`, as its runbook says.
**After step 8: moot.** Nothing is done here: search is on from the deploy of FN's pull
   request, not at facility one's listing. This is unnumbered, as the step above is.
   *Restated 2026-10-04 (R-2026-09-30-190 FN-A A3). Until then this step read, as restated
   the same day by FN-5: "Set `SEARCH_VISIBILITY` to public in a one-line pull request (its
   tests state both outputs), merge it, deploy the public dashboard and run
   `bash scripts/readback_pages.sh`. Then the founder reads the response headers of / and
   /about with a HEAD request and reports any X-Robots-Tag the repository does not set;
   Cowork reads the report. Whether and how a Cloudflare header is removed is the founder's,
   in Cloudflare, and is read back. That Cloudflare header is INFERRED, from a code comment
   (`apps/public-dashboard/functions/beds.json.ts`); nothing in the repository sets it or
   names it. This is unnumbered, as the step above is." And before that, as FN-5 kept it:
   "Remove the search block, shipped by its own letter before this step, as
   R-2026-09-30-188 FL-5 records. That letter is Cowork's, and it makes the source or
   build-configuration edit first. This is unnumbered, as the step above is."*

   **A note on search, not a listing step** (R-2026-09-30-190 FN-A A3): Search is on from the
   deploy of FN's pull request (the founder's word, 2026-10-04). After that deploy and its
   read-back, the founder reads the response headers of / and /about with a HEAD request and
   reports any X-Robots-Tag the repository does not set; Cowork reads the report. Whether and
   how a Cloudflare header is removed is the founder's, in Cloudflare, and is read back. That
   Cloudflare header is INFERRED, from a code comment (`apps/public-dashboard/functions/beds.json.ts`).

   *Deployed and read back 2026-10-05, from `d7a3477`: the read-back run read PASS and the header
   report is in (R-2026-09-30-192 FP-2; the founder's reading, pasted into Cowork's session).*
9. **The real path, end to end** (B1; R-2026-09-26-122 CX-1 b). Run it only once
   facility one is listed. The first publish from facility one's ward console, through
   `api.openbed.ng`, must succeed: the console says it was published. The count it
   published must then read back from `/beds.json` for that ward, read as step 8 reads
   it, within the snapshot's regeneration interval. **FAIL:** a refused publish, or a
   `/beds.json` that does not show that count. Stop and report it.

   **For a facility's login** (R-2026-09-27-144 DT, Bundle 2), publish TWO wards from the
   console, each from its own card with its own count, and publish each on its own:
   there is no control that publishes more than one. Both must say they were published,
   and both counts must read back from `/beds.json`, each for its own ward. **FAIL:** a
   refused publish, a ward whose card has no Publish button under the facility's login,
   or either count missing from `/beds.json`. Stop and report it.

   **OWED, 2026-10-08 (R-2026-09-30-215 GN): not ticked, and not yet runnable.** Facility one's ward
   console published its first counts at 12:01:42Z to 12:01:45Z (6, 2 and 2 beds), but the
   facility was re-listed at 12:02:53Z, AFTER them, so those publishes do not prove the listed
   path end to end. This step needs a publish made AFTER 12:02:53Z; Cowork will confirm it
   from `/beds.json`. It stays under B1's onboarding-checks row in the deferred-items register.
   **MET, 2026-10-10 (R-2026-09-30-217 GP), as ruled and relayed; I read nothing hosted.**
   Iduna's wards show "last reported at 10 Oct, 07:01 (Lagos time)", a publish made after the
   12:02:53Z re-listing. *The extent, stated: that is a reading of the public page's ward lines.
   What was relayed does not say whether the console's "published" message was seen or whether
   the count was compared with `/beds.json`; the ruling is recorded as given.* B1's
   onboarding-checks row, which cited this step, left the register in the same ruling.

   *Renumbered 2026-09-26 (R-2026-09-26-122):* steps 6 and 9 are new, and the old steps 6
   (List) and 7 (Read back) are now 7 and 8. Nothing cited them by number.

#### Facility one's hosted run, 2026-10-08 (relayed)

*Added 2026-10-08 (R-2026-09-30-215 GN), records only.* **Everything below was run by the founder on
2026-10-08, one step at a time, and read by Cowork. It is recorded as RELAYED, not
observed: I ran and read nothing hosted.** Where a reading was given as a verdict only, or
as a tail only, this says so. The founder's machine is not named here; one read-back
printed a local path in its header, and it is omitted.

**Facility one: Iduna Specialist Hospital, facility id `144cab4a-55af-4962-b2be-8c1003ece518`** (a private
facility; its name and id are already public, in `/beds.json`).

- **The agreement** was signed on 2026-10-07 (founder-reported). **The paperwork register's
  row 13** was approved by the founder on 2026-10-08 (basis: counsel's C4 applies only before
  the first public hospital signs; facility one is private), so the register reads 14 of 14
  Approved and step 1's CW-2 box is ticked, CLOSED 2026-10-08.
- **Order as it happened, which is not the order above.** The facility, its agreement, its
  contact and three wards (`MEDICAL_ADULT`, `PAEDIATRIC` and `MATERNITY`, each OFFERED) were
  entered, and the facility was **LISTED early, at 08:11Z, before any login existed.** Cowork
  saw it on openbed.ng reading "not currently reporting". **The founder unlisted it by SQL at
  about 08:45Z** (`UPDATE app.facility SET listed_at = NULL`, `UPDATE 1`, `COMMIT`); the 08:47Z
  snapshot held 0 facilities and the page showed the empty state. **That SQL step wrote no
  `app.audit_log` row**, because no operator function was used; the unlisting is on record
  only here and in the decision record.
- **The ward console precondition (step 5).** `readback_ward_console.sh` on app.openbed.ng read
  STOP: the deployed console was `87aa410` (#111). It was redeployed from `6866161` as
  deployment `4cfe8959`, and its read-back read PASS (stamp `6866161` on the deployment and on
  app.openbed.ng, bundle `index-_mU1UHE_.js`).
- **Step 3a:** the approval was recorded in admin by the founder. **Step 5b:** the facility's
  reporting login was provisioned (`FACILITY_REPORTER`): the facility's reporting login
  (account id and masked address in the records folder), the auth user created and confirmed.
  **Step 6b:** `claims_set` read `t`; `MEDICAL_ADULT`, `PAEDIATRIC` and `MATERNITY` each read
  `history_rows 0`; the last line was `ROLLBACK`. **After step 6,** the register read "Logins
  match the approved model: one login for the whole facility."
- **Before step 7:** the public number was called and was answered (founder-reported).
- **The first publishes** were made at 12:01:42Z to 12:01:45Z (6, 2 and 2 beds). **The founder
  re-listed the facility at 12:02:53Z, and it has been public at openbed.ng since.**
- **GN's hosted order (a) to (d)** is recorded under "031's apply" in step 5, with each reading's
  extent. In short: (a) the public dashboard, deployment `77d017ae`, read-back PASS on both hosts
  (stamp `0e287fc`); (b) 031 applied, fence 4 `PASS` against live data; (c) the admin app,
  deployment `321ba566`, read-back PASS (stamp `0e287fc`), straight after (b); (d) the street
  address entered, seen by Cowork on openbed.ng at 20:43Z.
- **OWED, not done, and NOT ticked:** step 2a's console read (above); step 3b, read-backs 5b
  then 5c (above); and step 9, which needs a publish AFTER 12:02:53Z (above).

*Restated 2026-10-08 (R-2026-09-30-215 GN), in the same change:* until then this subsection did not exist.

*Added 2026-10-10 (R-2026-09-30-217 GP), records only.* **Everything below was run by the
founder on 2026-10-10 and read by Cowork. It is recorded as RELAYED, not observed: I ran and
read nothing hosted.** The deploy itself, with its three failed attempts and the Ray IDs, is
recorded in `docs/runbook-cloudflare-pages-beds-json.md` under the run of 2026-10-10.

- **#133 merged** at `8e5c53b32a586403906fdd5043360cac74f92fe2`, by the founder, a normal
  merge, pinned to `d6886f14c9ae1239e70b217559029c588b9909bd`. *Evidence kind: relayed, then
  read by me from the API and git on 2026-10-10: state MERGED, that merge commit, two parents,
  the second `d6886f1`.*
- **Step 3b, PASS,** run before the deploy on the live page: 5b, then 5c, recovered in 9 s
  with no reload (above, at step 3b).
- **Step 9, MET,** with the extent of what was relayed stated at the step. **Step 2a:** the admin Console
  read is done on desktop; the admin view on a phone is OWED (restated by GQ, Addendum 1).
- **The deploy:** `ed6e258e`, from the deploy checkout at `8e5c53b`, by
  `bash scripts/deploy_pages.sh --branch main public-dashboard`; the stamp read back clean.
  The first three attempts failed before upload with an HTML 429 and nothing was uploaded;
  the fourth, through a VPN, uploaded 8 files with 9 already present.
- **`readback_pages.sh`: PASS on both hosts.** The privacy notice reads "Version 1.2" on both
  hosts, `openbed.ng` serves `/assets/index-DGAgb-UK.js`, and the facility-flags section
  printed no FLAG line.
- **Handset check: PASS** on one Android and one iPhone: "Near me" allowed, denied and in
  airplane mode; the copied link carries ward and area only.
- **Notice 1.2 went live with "Near me" in the same deploy.** Its first publication date,
  2026-10-10, is in `docs/legal/README.md`.
- **The wrangler 429 is closed** (R-2026-09-25-119 CU-1): the cause is Cloudflare's Lagos edge
  answering API calls from Nigerian networks, not the `GET /accounts` call. The deploy
  wrappers refuse that edge before building (`scripts/edge_guard.sh`), and every deploy
  runbook now has the VPN as its step before the command.

*Restated 2026-10-10 (R-2026-09-30-217 GP), in the same change:* until then the bullet above
that begins "OWED, not done, and NOT ticked" was the last word on steps 2a, 3b and 9; it is
history now, and each step carries its own line.

#### Changing a facility's reporting model

*Added 2026-10-06 (R-2026-09-30-201 GA; ruling FX P2).* Use this when management approves
the other model for a facility that already has logins: a facility that reported per ward
moving to one login for the whole facility, or the reverse. **Three steps, in this order,
because every other order is refused by name.** The approval history is append-only, so
nothing is overwritten: the earlier approval stays on file.

**1. Record the new approval** in the facility's detail view, exactly as step 3a does: the
model, the date the facility signed it, and the signer's job title, never a name.
**Read back:** the facility's register line reads "Logins do not match the approved model.
Approved: …. Active: …." That is the state MISMATCH. It is expected here, and this is the
one time it is.

**2. Deactivate the logins of the kind being replaced.** Founder SQL, never an operator
function, in 12.5 step 2's form but for one kind of login and not the whole facility. The
connection line waits, in order, for the facility id, the kind of login being replaced
(`WARD_STAFF` for ward logins, `FACILITY_REPORTER` for the facility's login), and then,
silently, the database URL:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -r FACILITY_ID; read -r LOGIN_KIND; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "update app.ward_account set is_active = false, deactivated_at = now() where facility_id = '$FACILITY_ID' and is_active and role = '$LOGIN_KIND'"
psql "$DATABASE_URL" -tAc "select count(*) from app.ward_account where facility_id = '$FACILITY_ID' and is_active and role = '$LOGIN_KIND'"
unset DATABASE_URL FACILITY_ID LOGIN_KIND
```

**Must read** the count `0`. **Read back:** the register line reads "Approved: …. Not set up
yet.", which is the state NOT_YET_PROVISIONED.

**3. Provision the new kind** by step 5a or 5b, as for a new facility, then read step 6's
line: the register reads "Logins match the approved model: …", which is the state MATCHES.

**What refuses the wrong orders.** Provisioning before step 1 is refused
`REPORTING_MODEL_NOT_APPROVED`, because the latest approval is still the old kind.
Provisioning between steps 1 and 2 is refused `REPORTING_MODEL_CONFLICT`, because the old
kind is still active. Deactivating at step 2 without step 1 leaves nothing approved to
provision to, so step 3 is refused `REPORTING_MODEL_NOT_APPROVED`.

### 12.5 Withdrawing an agreement

**Withdrawal is final in this version: the facility cannot record a new agreement or be
listed again (R-2026-09-24-100).**

Exactly as R-2026-09-24-82 BJ-1 e, restated by R-2026-09-24-86 BN-4. **Founder SQL, never
an operator function**: there is none, deliberately (BD-2 2). Each block is one step,
with its read-back.

**1. Set `withdrawn_on`.** The trigger takes the facility's wards off the public output
in the same transaction. `/beds.json` follows within the regeneration interval.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -r FACILITY_ID; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "update app.facility_agreement set withdrawn_on = (now() at time zone 'Africa/Lagos')::date where facility_id = '$FACILITY_ID' and withdrawn_on is null"
psql "$DATABASE_URL" -tAc "select withdrawn_on is not null from app.facility_agreement where facility_id = '$FACILITY_ID'"
unset DATABASE_URL FACILITY_ID
```

**Must read** `UPDATE 1`, then `t`.

**2. Deactivate the facility's ward accounts.** A ward is refused on its very next
request, because `app.assert_member` checks `is_active` on every call (011:96-111). The
console already tells a ward it has been switched off.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -r FACILITY_ID; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "update app.ward_account set is_active = false, deactivated_at = now() where facility_id = '$FACILITY_ID' and is_active"
psql "$DATABASE_URL" -tAc "select count(*) from app.ward_account where facility_id = '$FACILITY_ID' and is_active"
unset DATABASE_URL FACILITY_ID
```

**Must read** the count `0`.

**3. Clear `listed_at`**, so the register reads "Not listed".

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -r FACILITY_ID; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "update app.facility set listed_at = null where id = '$FACILITY_ID'"
psql "$DATABASE_URL" -tAc "select listed_at is null from app.facility where id = '$FACILITY_ID'"
unset DATABASE_URL FACILITY_ID
```

**Must read** `t`.

*Restated 2026-09-24 (R-2026-09-24-100 CB-1 c).* Until then step 3 also read "Publishing
again needs a deliberate new agreement and a new listing." That sentence is superseded:
this version has no path to either. `app.facility_agreement` holds one row per facility
(`database/migrations/021_facility_agreement_and_contact_write.sql:150`),
`operator_record_agreement` never replaces it (`:582`), and listing refuses a withdrawn
agreement (`:282`).

**4. Read back `/beds.json`:** the facility is gone from it. Use
`bash scripts/readback_pages.sh`.

**5. On the 31st day after `withdrawn_on`, after 02:37 UTC, read the retention jobs'
runs.** *Added 2026-09-27 (R-2026-09-27-137 DM-2 d).* From that day,
`openbed_check_withdrawn_facility_accounts` fails while any account at the facility is
still active, which is how a missed step 2 is seen. The erasure and the session pruning
must also have run. This block only reads.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select j.jobname, count(d.runid) filter (where d.status = 'succeeded'), count(d.runid) filter (where d.status = 'failed') from cron.job j left join cron.job_run_details d on d.jobid = j.jobid and d.start_time > now() - interval '31 days' where j.jobname in ('openbed_check_withdrawn_facility_accounts', 'openbed_erase_lapsed_ward_logins', 'openbed_prune_ended_auth_sessions') group by j.jobname order by j.jobname"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select j.jobname, d.start_time, d.return_message from cron.job_run_details d join cron.job j on j.jobid = d.jobid where j.jobname in ('openbed_check_withdrawn_facility_accounts', 'openbed_erase_lapsed_ward_logins', 'openbed_prune_ended_auth_sessions') and d.status = 'failed' and d.start_time > now() - interval '31 days' order by d.start_time"
unset DATABASE_URL
```

**Must read** three lines, one per job, each ending `|0`, and a first count of 1 or
more. The second query must print nothing. **Any failed run is a STOP:** paste both
outputs back. A `WITHDRAWN_FACILITY_ACTIVE_ACCOUNTS` message means step 2 was missed.
Nothing is erased for an active account; deciding what to do with one is the founder's.

- [ ] Withdrawal (facility id, date of each step, and each reading, step 5's included)

### 12.6 Erasing a contact

A contact is a named person's data (R-2026-09-24-88 BP-5). Erasing it never touches the
agreement (BD-2 5).

**1. Delete the facility's contact row.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -r FACILITY_ID; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "delete from app.facility_contact where facility_id = '$FACILITY_ID'"
psql "$DATABASE_URL" -tAc "select (select count(*) from app.facility_contact where facility_id = '$FACILITY_ID') || '|' || (select count(*) from app.facility_agreement where facility_id = '$FACILITY_ID')"
unset DATABASE_URL FACILITY_ID
```

**Must read** `DELETE 1`, then `0|1`: the contact is gone and the agreement is intact.

**2. Read it back in the admin app.** The facility's detail view shows "No contact on
record" (`operator_get_contact` returns `contact: null`), and a listed facility's
register card warns "No contact on record".

**3. The copies outside the database** — mail correspondence, the agreement papers'
covering email, anything the founder holds — are the founder's to find and handle.
Note what was found.

**4. Record** the date the request was received and the date the erasure was completed.

- [ ] Erasure (facility id, request date, completion date, and each reading)

---

## What remains un-automatable, and stays that way

| Property | Why no test can cover it |
|---|---|
| Region pin | Assertable via the Management API, declined on credential-surface grounds |
| Hosted exposed-schemas list | A dashboard setting with no in-database representation — **but not unobservable.** Discharged by hand probe on 2026-09-13: the live project's `PGRST106` body carries `hint: "Only the following schemas are exposed: public, graphql_public"` (step 2). No test carries it, because the suite never targets hosted (step 6). `extra_search_path` is a separate setting, discharged by its own single-field probe on 2026-09-13 (step 2): `public, extensions`, the untouched Supabase default |
| Hosted Auth Site URL and redirect allowlist | A dashboard setting with no in-database representation, the same idiom as the exposed-schemas list. Decided 2026-09-14 (the decision record, held outside this repository, D2): the Site URL is on `app.openbed.ng`, and `openbed.ng` is never an auth redirect target. **The Site URL is exactly `https://app.openbed.ng`, and the redirect list is exactly `https://app.openbed.ng/` and `https://admin.openbed.ng/`**: the strings the apps send (R-2026-09-23-71 D, amending D2's "confined to it"; slashes by R-2026-09-23-72 AZ-1). A redirect that does not match falls back silently to the Site URL, and that is a STOP. The strings and their read-back are under "Entering the Site URL and redirect URLs" above. **Observed 2026-09-14 (step 9): the hosted Site URL is still http://localhost:3000, the Supabase default.** It arrives as `redirect_to` in every link examined, so a ward clicking a real link today is sent to their own machine. It becomes https://app.openbed.ng when the app exists. Record the exact hosted strings here when they are entered. **On 2026-09-25 they were entered (H3, R-2026-09-25-108): Site URL `https://app.openbed.ng`; redirect URLs `https://app.openbed.ng/` and `https://admin.openbed.ng/`, exact, no wildcards** (the founder's entry, read by Cowork from dashboard screenshots). **The observed `redirect_to`, 2026-09-25 (H6 step 6, by script, R-2026-09-25-113): `https://admin.openbed.ng/`, as sent and decoded. PASS.** *Restated 2026-09-25;* until then this read "The observed `redirect_to` is still open: it is read at H6 step 6, by script." The values in `supabase/config.toml` are local-only |
| Hosted role attributes | A property of Supabase-managed roles; no migration can assert it and a platform upgrade or project restore can change it. **Observed 2026-09-15 by Cowork, read-only:** hosted `postgres` and `service_role` are both `rolsuper f`, `rolbypassrls t`, identical to local. The old row said the local role graph differs from the hosted one; on these attributes it does not. Re-observe after any Supabase platform change |
| Hosted auth session bounds (`timebox`, `inactivity_timeout`) | A dashboard setting with no in-database representation. Both bounds ARE proved locally in `tests/db/auth_refresh_live.test.ts`; the hosted values are step 3 |
| Magic-link single-use and expiry | Enforced by Supabase auth, not by this schema, since `app.invite` no longer holds a token. Step 9 is the hand check, partly closed on 2026-09-14. Closing it needs custom SMTP, which is recorded once, as the email-provider row of the open processor obligations in the decision record, held outside this repository |
| E2E harness: `session_replication_role` via supautils — **LOCAL AND CI ONLY** | A vendor dependency of `tests/e2e/_harness.ts`'s `seedE2eCorpus()`, found 2026-09-15 while correcting a false "because superuser" claim. Setting `session_replication_role` needs superuser **by default**, and `postgres` is `rolsuper f`. On PostgreSQL 17 (`supabase/config.toml` pins `major_version = 17`) there is another route: `GRANT SET ON PARAMETER session_replication_role`, available since PG15. **That route is not the one in use here:** `has_parameter_privilege('postgres', 'session_replication_role', 'SET')` is f (observed 2026-09-15). `postgres` can set it because it is a member of `supabase_privileged_role` (= `supautils.privileged_role`), and `session_replication_role` is on `supautils.privileged_role_allowed_configs`. **Observed** locally on 2026-09-15, and in CI on 2439938 through the `golden-path` job's frontier ratchet, `tests/e2e/ratchet.test.ts`. That is 10 tests, not the 20-step golden path. Its anti-vacuity leg, and its "every step at or before the frontier PASSED" leg, cannot be green unless the corpus seeded, and both were green. **Failure mode:** grant absent → `seedE2eCorpus()` fails loudly and seeds nothing, never half a corpus. **Not a hosted dependency:** the E2E never targets the hosted project, so there is no hosted equivalent to look for. Re-observe after a Supabase CLI or Postgres image upgrade |
| Branch protection and its required-check set | A GitHub setting; reading it in CI needs a token this public repository should not carry |
| Push protection | A GitHub repository setting; CI runs after the push |

Adding a test that appeared to cover any of these would be worse than the gap,
because it would stop anyone looking.

