# Runbook — `/beds.json` on Cloudflare Pages (A1 sprint, Bundle 1)

**Every step here is OWED, and its owner is the founder.** The implementer has no
Cloudflare access and is issued no deploy token (R-2026-09-17-11 B4, declined
deliberately). Bundle 1 merges with these seven steps open. **Bundle 2 — migration
018 — started on your report of sections 5 and 6, not on Bundle 1's merge**
(R-2026-09-17-11 C): the ordering exists so there is never an interval with no
public read path, and merging code does not open one.

**STATUS, 2026-09-22: the gate is DISCHARGED AND THE BOUNDARY IS CLOSED.** Sections 5
and 6 and read-back 5b were run and quoted on deployment `76fe917`, all four EVIDENCE observations
passed (R-2026-09-21-47), migration 018 was written and merged, and **it was applied
to the hosted project on 2026-09-22 at 05:40:40 UTC** (R-2026-09-22-52). Step 5 of
`docs/runbook-supabase-project-creation.md` carries the pre-apply reading, the apply
and the read-back.

*Restated 2026-09-22 (R-2026-09-22-52), under the restate rule below.* Until then
this paragraph read *"**migration 018 is written and merged**. It is NOT yet applied
to the hosted project — that is step 5 of the Supabase runbook, and it is where the
boundary actually closes."* It closed exactly there.

**THE RESTATE RULE APPLIES TO THIS FILE TOO** (R-2026-09-21-50): every section here
that states an expected hosted state a migration can change is restated in the
change that ADDS the migration. See the rule in step 5 of the Supabase runbook for
why it was widened — 018 falsified two sections of that document and the change
that added it restated neither.

**Sections 6 and 7 are GATED by section 4, the custom-domain cutover** (R-2026-09-18-16
C2, amending R-2026-09-17-12, which wrote them as independent). The WAF
rate-limiting rule is zone-level, and section 6 is worded on `openbed.ng` by the
EVIDENCE gate on migration 018, so both need `openbed.ng` live on the Pages project
first. Neither may be marked met from a `*.pages.dev` URL.

**The ORDER is unchanged; the REASON given for it was wrong until 2026-09-21
(R-2026-09-21-42).** This paragraph read "The Cache API works only on a custom
domain". That is a `*.workers.dev` fact about Workers, and a Pages Function on
`*.pages.dev` is not that. Cloudflare's Cache API reference: *"Workers deployed to
custom domains have access to functional `cache` operations. So do Pages functions,
whether attached to custom domains or `*.pages.dev` domains."* The gating stands
because the gate is worded that way, not because the mechanism is absent elsewhere.

**What was proved before this runbook, and what was not.** Locally, under
`wrangler pages dev` against the local Supabase stack (2026-09-18): the route
`/beds.json` resolves; it returns 200 with
`Cache-Control: public, s-maxage=30, stale-while-revalidate=300` and the fixture's
envelope; it works with both key families (the legacy JWT and a new `sb_secret_`
key); and a second request inside `s-maxage` was served from the local cache
simulation after the origin had moved on. **None of that proves the edge.** A
header set in code can be stripped by the platform, and a local cache is a
simulation. ~~**The cache path cannot be exercised on Cloudflare at all before the
custom domain exists** — on `*.pages.dev` the Cache API has no effect by design.~~
**CORRECTED 2026-09-21 (R-2026-09-21-42): it can.** Pages Functions have functional
cache operations on `*.pages.dev` as well as on custom domains, per the reference
quoted in the gating note above. What remains true is the sentence after it.
The local simulation is evidence that the cache code path EXECUTES; it is **not**
evidence for the cache criterion, which stays OWED and UNMET until section 6 observes
a hit on the custom domain (R-2026-09-18-17 B1). Sections 5 and 6 are the only proof
of the edge, and they are yours.

Run every block **in bash or with `zsh -f`**, and paste one block at a time. The
blocks hold commands only; default interactive zsh does not treat `#` as a comment.

**One exception to how these blocks were verified, stated rather than left implied.**
Every fence here is verified by pasting it, except the deploy step's: pasting it
**performs a deployment** to the live project. It was verified by reading instead —
the same reasoning the deploy step itself gives for not testing the `--branch`
question against this project, since that project's deploy history is evidence in an
open question. A fence with a side effect on production is not made safe by being
short.

---

## 1. The Pages project — create it, or confirm the one that exists

**THIS PROJECT IS DIRECT-UPLOAD, NOT GIT-CONNECTED. REPORTED by the founder,
2026-09-20:** the dashboard offers no **Retry deployment** button, and the project
was created by `wrangler pages project create` rather than by connecting a
repository. Not independently verified from inside the repository, and it cannot be
— nothing here can read a Cloudflare project's settings.

**What follows from it, and it is the reason this section was rewritten: pushing to
`main` does not deploy anything.** Until 2026-09-20 this runbook said it did. A
merge changes the repository and leaves the running site untouched, silently. Every
deployment is an explicit upload from a working tree — the deploy step below.

- **Project name** `openbed-public-dashboard` — it matches `name` in
  `apps/public-dashboard/wrangler.toml`.
- **Root directory** and **Build output directory** are git-build settings and do
  **not** exist for a direct upload. Their job is done instead by
  `pages_build_output_dir` in `apps/public-dashboard/wrangler.toml`, and by the
  directory you run `wrangler` from — see the deploy step.
- **Production branch** — this one still exists, and it decides which deployments
  read the **Production** environment variables. It is the value the deploy step's
  `--branch` must match. **Read it rather than assuming `main`:**
  `npx wrangler pages project list` prints it.

**Symptom that the Function is not in the upload:** `/beds.json` answers **200 with
`content-type: text/html`** — the SPA's `index.html`, served as a fallback because
no Function matched. It looks like success. The edge-headers step's content-type
check is what catches it; this exact fallback was observed locally for an unrouted
path. Under direct upload the cause is that `wrangler` ran from the wrong directory,
so `functions/` was never discovered.

**Do not add a zone Cache Rule for `/beds.json`.** The Function caches its own
response (see the cache-hit step). A zone rule would serve a cached response before the Function
runs, and Cloudflare warns that caching in front of Pages Functions can break them.

## 2. The Function's environment — ONE variable, Production

In the Pages project's environment-variable settings, for the **Production** environment (the menu label is Cloudflare's and is not recorded here, because it was not observed):

- `SUPABASE_SERVICE_ROLE_KEY` — **the hosted secret key, `sb_secret_…`**, added as
  an **encrypted secret**. This project's legacy JWT keys are disabled, so the new
  secret key is the only service credential.

**THERE USED TO BE TWO, AND `SUPABASE_URL` IS NO LONGER ONE OF THEM**
(R-2026-09-22-59). The origin the Function calls is now tracked configuration in
`packages/origins/origins.json`, chosen at runtime from the request's hostname, and
nothing on the `/beds.json` path reads that variable any more. **On
`openbed-public-dashboard` it was deleted from the Production environment on
2026-09-23** (section 8, R-2026-09-23-69; the founder's own reading of the action).
**The Preview environment was not read**, so whether it still carries the variable is
not recorded. On any other project it is dead config until section 8 removes it —
gated, never done here. *Restated 2026-09-23 (R-2026-09-23-69); until then this read
"On an existing project it is still SET, and it is dead config".*

**Why it moved, recorded because the reason is the useful part.** It was an
*encrypted* secret, so its value could not be read back — which meant the address
this Function called was not a fact anybody could establish, from the repository or
from the dashboard. An origin is not a credential and gains nothing from being
stored like one.

**The two key families are sent differently, and getting it wrong looks like a
permissions problem rather than an auth one.** The Function chooses by the key's
prefix (`authHeaders` in `packages/snapshot/src/serve.ts`):

| key family | where | headers the Function sends | observed if sent the other way |
|---|---|---|---|
| new secret key, `sb_secret_…` | **hosted** (legacy keys disabled) | `apikey` only | Supabase's API-keys guide: these keys "aren't JWTs, [so] anything that tries to verify one as a JWT fails" |
| legacy JWT service key, `eyJ…` | the **local** stack | `apikey` **and** `Authorization: Bearer` | with `apikey` alone the request runs as **anon**: 401, `42501` permission denied on `snapshot_current` |

These are the implementer's findings of 2026-09-18, cited to where they were read:
the Supabase guide for the first row, and a run against the local stack for the
second. They were not re-verified by Cowork.

**Never** give either a `VITE_` prefix — Vite inlines `VITE_` variables into the
browser bundle. **Never** put either in `wrangler.toml`, which is committed.

**WHICH DEPLOYMENTS SEE THESE VARIABLES.** A variable saved under **Production** is
read only by a deployment that counts as production — under direct upload, one made
with `--branch <production branch>`. That is why the deploy step requires the flag,
and it is worth reading that step before saving anything here. Two consequences
follow. A deployment made on any other branch value reads the **Preview** set
instead, and finds these unset. And **saving a variable does not reach deployments
that already exist** — it binds when a deployment is created, so a change here needs
a fresh deploy to take effect (OBSERVED 2026-09-20: variables added to Production
while a deployment was live did not reach it; a new deploy picked them up).

**Symptoms:**
- **500, `SUPABASE_SERVICE_ROLE_KEY is not set in the Function environment`** —
  the variable is missing, or set under Preview rather than Production, or set
  after the running deployment was created.
- **502, `the origin refused the service-role credential (HTTP 401)`** — the wrong
  key was pasted, most often the **publishable** key instead of the secret one, or
  a key that has been revoked. Supabase also returns 401 for a secret key sent from
  a browser `User-Agent`; a Function should not send one, so if 401 persists with
  the right key, that is the next thing to rule out.
- **502, `the origin rejected the snapshot read (HTTP 4xx)`** — the tracked origin
  is wrong, or the project it names is not the one holding the snapshot. **This is
  no longer fixed in the dashboard**: it is a change to
  `packages/origins/origins.json` and a redeploy.

## 3. Deploy

**FIRST, because the lockfile changed on 2026-10-07 (R-2026-10-07 GL): run the refresh below in full, including its `npm ci --include=optional`.** A deploy checkout whose `node_modules` predates that change still holds the old sharp, and a refresh cut down to its `git` half keeps it. **It changed again with the build-tool update of 2026-12-27 (R-2026-09-30-222 GU), which replaced vite, wrangler and workerd for security advisories**, so the same holds for a checkout older than that, and the first deploy after it is read back in full.

**Deploy from the deploy checkout, never from a working tree (R-2026-09-23-70, after
#67).** The implementer's working tree is a clone of this repository too, and a
`git checkout main` there was refused on 2026-09-23 over uncommitted work in progress.
The deploy checkout is a separate `git worktree`, detached at `origin/main`, that
nothing else writes to. Before every deploy, set `DEPLOY_TREE` in this shell to its path (the commands below refuse to run while it is unset, so they cannot fall through to the working tree you are standing in), refresh it, and read its HEAD:

```bash
git -C "${DEPLOY_TREE:?set DEPLOY_TREE to the deploy checkout first}" fetch origin && git -C "$DEPLOY_TREE" checkout --detach origin/main && (cd "$DEPLOY_TREE" && npm ci --include=optional)
cd "${DEPLOY_TREE:?set DEPLOY_TREE to the deploy checkout first}" && git rev-parse HEAD
```

*Restated 2026-10-03 (R-2026-10-03-FH FH-3 c, -184). Until then the refresh line above ended with a bare `npm ci)`. The flag guards against an `omit` setting that skips optional packages, and the founder's was empty (`npm config get omit` printed nothing), so on 2026-10-03 it would have changed nothing: the first `npm ci` still left out the native workerd binary for the platform, most likely after a failed optional download, which npm skips without saying so (INFERRED; nothing else was observed). What catches that is the deploy wrappers' own toolchain check, which runs before any build or upload, and not the flag.*

The last line must print the commit you mean to deploy. Every command below runs from
that directory.

**This project is direct-upload (see the Pages-project step). Pushing to `main`
deploys nothing.** Build, then upload explicitly:

```bash
cd apps/public-dashboard
npx wrangler pages deploy --branch main
```

Substitute the production branch the Pages-project step told you to read; `main` is
written here because that is what this project reports, not because it is a default
to assume.

Three things about that command, each of which has its own failure if you drop it:

- **Always pass `--branch` explicitly.** It is what makes the deployment count as
  production and read the Production variables from the environment step. Pass it
  every time, including when the value looks obvious.
- **Pass no positional directory.** `apps/public-dashboard/wrangler.toml` declares
  `pages_build_output_dir`, and supplying a path as well conflicts with it.
- **Run it from `apps/public-dashboard`.** That is what lets wrangler discover
  `functions/` and compile `/beds.json` into the upload. From the repository root it
  will not, and you get the text/html fallback described in the Pages-project step.

Build first, from the repository root, so the upload carries current output:
`npm run build`. **Do not use `apps/public-dashboard/build.sh` here** — that is the
Pages *git* build command, and it exits early when nothing under
`apps/public-dashboard` or `packages/` changed, leaving no `dist` to upload.

*Added 2026-10-03 (R-2026-10-03-FI FI-3, -185). The command above is a wrangler run outside the deploy wrapper, so the wrapper's setting does not cover it: `scripts/deploy_pages.sh` turns wrangler's usage telemetry off (`WRANGLER_SEND_METRICS=false`) for the steps it runs, and the founder may also run `npx wrangler telemetry disable` once on the deploy machine.*

**OBSERVED 2026-09-20**, against this project: the command above returned
`Compiled Worker successfully`, `Uploading Functions bundle`, and a deployment URL;
a request to that deployment's `/beds.json` then returned the live snapshot, which
is only possible if the Production variables bound.

> **NOT CONFIRMED — what happens if `--branch` is omitted.** Cloudflare's Wrangler
> Configuration page, under "Production and preview deployments", says the flag is
> optional and that Wrangler infers the branch from the repository you are in — but
> that sentence is conditioned on *"If you use git integration"*, and this project
> is direct-upload. **No deploy without `--branch` has been run here**, so whether
> omitting it yields a preview deployment on this project is inferred, not observed.
> The instruction above does not depend on it either way.
> **What would close this:** one deploy with `--branch` omitted against a
> **non-production** Pages project, or Cloudflare documenting the non-git case.
> **Do not run that test against this project** — its deploy history is evidence in
> the open question of what is running versus what was reviewed
> (the 2026-09-20 handoff on the direct-upload finding, held outside this repository).

Then, in the deployment's **Functions** tab, `/beds.json` must be listed.

**Symptom:** the Functions tab is empty or absent — wrangler was run from the wrong
directory; see the third bullet above.

## 4. Custom-domain cutover — `openbed.ng` on the Pages project. GATES sections 6 and 7

> ### HOLD LIFTED 2026-09-21 — THIS STEP IS NOW THE NEXT FOUNDER ACTION
>
> **The hold below was lifted by R-2026-09-20-36 A2 and the conditions it named are
> met** (R-2026-09-21-40). It is kept, struck through in effect rather than deleted,
> because the reasoning is what makes the lift checkable: a reader who finds only
> "go ahead" cannot tell whether the hazard was closed or forgotten.
>
> **What lifted it, each observed rather than assumed:** the empty-state wording and
> the crawler controls merged (#49, #54); the founder deployed from that tree and
> reported the deployment (R-2026-09-21-37, recorded DEPLOYED under -40); and the
> rendered empty state was read back from the deployed artifact in the words a
> visitor sees.
>
> **THE ORIGINAL HOLD, 2026-09-20, for the record:**
>
> **Cowork rescinded its own instruction.** This step was listed as the founder's
> first action on 2026-09-19. It is held because **pointing `openbed.ng` at the Pages
> project would publish the empty-city page to a real domain.**
>
> No facility has been onboarded. The served document carries `"wards":[]` and
> `"facilities":[]`, and the deployed page renders that as an empty list — nothing on
> it distinguishes *no facility has joined* from *no beds are available*. A visitor
> may be routing an ambulance, and those are different facts.
>
> **The apex timing out is currently the only thing limiting exposure.** The
> `*.pages.dev` alias is reachable, which is why the fix is not merely cosmetic.
>
> **What lifts the hold, in order:** the empty-state wording and the crawler controls
> (`robots.txt`, and `X-Robots-Tag` on `/beds.json`) merge; the founder deploys from
> that tree and reports the deployment per *Reporting back*; and only then is this
> step performed. **All three are now done.**

**THIS SECTION AND SECTIONS 5 AND 6 ARE WHAT LIFT THE EVIDENCE GATE ON MIGRATION 018**
(R-2026-09-20-28 B, restated by R-2026-09-21-40). That gate names three things, and
**none of them can be observed on a `*.pages.dev` host**:

1. the apex resolves to Cloudflare, **not** to a `192.0.2.x` TEST-NET-1 placeholder;
2. this cutover is done — `https://openbed.ng/beds.json` reaches the Function;
3. section 5's values and section 6's cache hit are observed **on that URL**.

018 was not written until those were quoted back. **They were, on 2026-09-21
against deployment `76fe917`: all four observations passed and 018 is now written
and merged (R-2026-09-21-47).** The earlier deployment report of 2026-09-21 was
`*.pages.dev` evidence and discharged none of them, which is why this gate needed
a second, custom-domain run.

Attach `openbed.ng` to the Pages project as a custom domain, and confirm the
dashboard reports it active. **Nothing in sections 6 and 7 may be attempted, or marked
met, before this section is done** — section 6 is worded on `openbed.ng` by the EVIDENCE
gate on migration 018, and the rate-limiting rule lives on the `openbed.ng` zone.
(Not because the Cache API is absent on `*.pages.dev`; it is not. See the gating note
in the overview.)

**Stop condition:** a request to `https://openbed.ng/beds.json` reaches the
Function — section 5's checks pass on that URL.

**Symptom:** `openbed.ng` still serves something else, or not at all — the domain
is not yet attached to this Pages project, or its DNS has not moved. Sections 6 and 7
wait.

## 5. Observe the headers FROM THE EDGE — on the custom domain

Use the **custom domain** (`https://openbed.ng/beds.json`) once section 4 is done, not
the `*.pages.dev` preview URL — section 6's observation is owed on `openbed.ng`, so
observe both steps on the same URL. The first line waits for you to paste it.

**A `cf-cache-status` line appears in this step's output too. It is printed, not
judged** — `DYNAMIC` is the expected value for this URL and is not one of the three
stop conditions below. Section 6 explains why.

```bash
read -r BEDS_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
curl -sS -o /dev/null -D - "$BEDS_URL" | grep -i -E '^HTTP|^cache-control|^content-type|^cf-cache-status'
unset BEDS_URL
```

**Stop condition — all three exactly, observed rather than inferred:**

- `HTTP/2 200` (or `HTTP/1.1 200`)
- `cache-control: public, s-maxage=30, stale-while-revalidate=300`
- `content-type: application/json; charset=utf-8`

**Name the pass by these values, never by a negation** — "not 404" or "some 2xx"
would pass the step-1 fallback.

**IF THE COMMAND PRINTS NOTHING AT ALL, that is not a pass and not a fail — it is a
check that did not run.** `grep` exits 0 on a match, 1 on no match and **2 when it
could not run**, and all three look identical here: an empty screen. An unset or
mistyped `$BEDS_URL` produces the same empty screen, because `curl` writes its error
to stderr and `grep` then has nothing to match. **Re-run without the pipe** —
`curl -sS -o /dev/null -D - "$BEDS_URL"` — and read what actually came back before
recording anything. **Symptoms:** `content-type: text/html` is section 1;
a different or missing `cache-control` means something on the zone rewrote it (a
Transform Rule or Cache Rule); a 5xx means go to section 2's symptoms.

**503, `no snapshot has been generated yet`** — `public.snapshot_current` is empty.
A freshly created or reset database has no snapshot row until the generator runs:
the implementer observed on 2026-09-18 that a local `npm run db:reset` leaves the
table empty, because the seed pauses the pg_cron jobs and never calls the
generator. On hosted, the `openbed_regenerate_snapshot` job (migration 017) fills
it every minute, so a 503 there means the job is not running — read `cron.job` and
`cron.job_run_details` as in `docs/runbook-supabase-project-creation.md` step 5.

Then confirm the body is the snapshot and not an error document:

```bash
curl -sS "$BEDS_URL" | head -c 120
```

**Stop condition:** the output begins `{"v":` with a number, and carries a `"wards":`
key whose value is a JSON array. An `{"error":` body is a failure whatever the
status line said.

**`"wards":[]` PASSES THIS STEP. Do not report it as a failure.** Until 2026-09-20
this stop condition demanded `"wards":[[` — an array containing at least one ward —
which **cannot match a healthy system that has no facilities onboarded yet**, and
would have made this step read FAILED on a correct deployment. OBSERVED 2026-09-20:
the deployed Function returned `{"v":4993,"wards":[],"facilities":[],…}`, while
`app.facility`, `app.ward_status`, `public.ward_public` and `public.facility_public`
were all at zero rows and `public.snapshot_current` held 1440 rows generated one per
minute. **An empty `wards` array is a question about onboarding, not about this
deployment**, and the two must not be confused: the generator faithfully publishing
an empty city is the system working.

## 6. Prove THE FUNCTION'S OWN CACHE served the second request — same custom domain. GATED by section 4

The Function stores a 200 with Cloudflare's Cache API, and **marks every response
with what it actually did** — `x-openbed-edge-cache`. That marker is the whole
measurement here; read why below before substituting anything else for it.

The Cache API is **per data centre, not global**, so make the two requests from the
same place, within 30 seconds. **`cf-ray` is in the grep so you can SEE which data
centre answered** — read the part after the hyphen.

```bash
curl -sS -o /dev/null -D - "$BEDS_URL" | grep -i -E '^HTTP|^content-type|^x-openbed-edge-cache|^cf-cache-status|^cf-ray'
curl -sS -o /dev/null -D - "$BEDS_URL" | grep -i -E '^HTTP|^content-type|^x-openbed-edge-cache|^cf-cache-status|^cf-ray'
```

**PRECONDITION, read this before reading the marker: BOTH BLOCKS MUST SHOW THE SAME
DATA CENTRE.** `cf-ray` ends in the colo code — `cf-ray: a3ea1b758c5bd081-CDG` is
Paris. **If the two blocks end in different codes the requests were answered by
different data centres, the Cache API is per data centre, and a `miss` is exactly
what a perfectly working cache produces.** That is a RE-RUN, not a result. Do not
record it either way.

**MEASURED 2026-09-21, which is why this precondition exists rather than being a
footnote:** reads of the snapshot from this project in one day came from **six**
data centres — LOS 13, CDG 12, PER 6, LIS 2, MRS 1, DUB 1 — and pairs landing in
different colos seconds apart were observed. Without `cf-ray` this step could have
reported "the cache is broken" on a working cache.

**Stop condition — all three from the SECOND block, with the precondition above met:**

- `HTTP/2 200` (or `HTTP/1.1 200`)
- `content-type: application/json; charset=utf-8`
- `x-openbed-edge-cache: hit`

The first block normally reads `x-openbed-edge-cache: miss`. A `hit` on the first is
fine too — someone else may have warmed that data centre.

**THEN PROVE THE PROBE CAN ALSO FAIL, which is part of this step and not optional.**
Wait **more than 35 seconds** — past `s-maxage=30` — and run one more:

```bash
sleep 40
curl -sS -o /dev/null -D - "$BEDS_URL" | grep -i -E '^HTTP|^content-type|^x-openbed-edge-cache|^cf-cache-status|^cf-ray'
```

**Stop condition:** that one reads `x-openbed-edge-cache: miss`. Same URL, same
artifact, opposite verdict, minutes apart. **A probe nobody has seen fail is not
evidence** (method note 23), and this is how this one earns its pass in the same
sitting that uses it. Quote all three blocks.

### THE HALVES OF THIS PROBE, BOTH MEASURED BEFORE THE FOUNDER RUNS IT

Method note 23: a probe nobody has seen fail is not evidence. Taken by the
implementer on 2026-09-21, pasted into `zsh -f -i`, output unfiltered, against
`openbed.ng` carrying the deployment that PREDATES the marker:

```
$ BEDS_URL=https://openbed.ng/beds.json
$ curl -sS -o /dev/null -D - "$BEDS_URL" | grep -i -E '^HTTP|^content-type|^x-openbed-edge-cache|^cf-cache-status|^cf-ray'
HTTP/2 200
content-type: application/json; charset=utf-8
cf-cache-status: DYNAMIC
cf-ray: a3ea303ef93dff34-CDG
---- second request ----
HTTP/2 200
content-type: application/json; charset=utf-8
cf-cache-status: DYNAMIC
cf-ray: a3ea3051ba45a105-CDG
```

**Both blocks end `-CDG`, so the same-data-centre precondition IS met** — this pair
is a legitimate reading, not a colo split to be re-run.

- **The FAILING half is demonstrated.** No `x-openbed-edge-cache` line at all, so
  the stop condition is **not** met — the correct verdict against an artifact whose
  Function does not set it. The founder's `DYNAMIC` is reproduced independently.
- **The PASSING half is OWED, and this step says so rather than implying it was
  checked.** It arrives on the first run against a deployment carrying the marker.

**TWO CONTROLS, SAME SITTING, AND THE FIRST IS THE WHOLE ARGUMENT FOR THE REWRITE:**

```
$ curl -sS -o /dev/null -D - https://openbed.ng/nonexistent-path | grep -i -E '^HTTP|^content-type|^x-openbed-edge-cache|^cf-cache-status|^cf-ray'
HTTP/2 200
content-type: text/html; charset=utf-8
cf-cache-status: DYNAMIC
cf-ray: a3ea3055cf347ad7-CDG
```

**A path with NO FUNCTION AT ALL returns `cf-cache-status: DYNAMIC` too.** So on
this zone that header does not distinguish a working Function from a missing one,
let alone a cache hit from a miss. It is `content-type` that exposes the fallback,
which is why it is in the grep and in the stop condition.

```
$ curl -sS -o /dev/null -D - https://openbed-public-dashboard.pages.dev/beds.json | grep -i -E '^HTTP|^content-type|^x-openbed-edge-cache|^cf-cache-status|^cf-ray'
HTTP/2 200
content-type: application/json; charset=utf-8
```

**No `cf-cache-status` line at all on the `*.pages.dev` host** — it is not a customer
zone, so nothing stamps one. That is what the superseded note below once read as
"an inert Cache API". It was never evidence about the Function's cache either way.

### `cf-cache-status` IS PRINTED HERE AND IS NOT A PASS OR FAIL CONDITION

It is in the grep so it is on the record, not because it measures this step.

**`cf-cache-status` is the ZONE CDN's verdict about the zone's own cache. It is not
this Function's cache, and it cannot report on it.** Cloudflare's Cache API reference
calls the two mechanisms "independent". For this URL the zone's verdict is
**`DYNAMIC`** — documented as "Cloudflare determined at request time that the asset
is not eligible for cache, so the request went to the origin web server **without a
cache lookup**", which happens when "the requested asset is not one of the default
cached file extensions (for example, HTML or JSON) and no rule instructs Cloudflare
to cache it". `/beds.json` is JSON with no Cache Rule. **So `DYNAMIC` is the correct,
expected value on every request — hit or miss — and seeing it is not a finding.**

**MEASURED 2026-09-21, and it is why this step was rewritten.** The founder ran the
previous version of this step on `openbed.ng` after the cutover and got
`cf-cache-status: DYNAMIC` on both requests. The previous stop condition was
`cf-cache-status: HIT`. **That condition could never have been met**, whatever the
Function's cache was doing — the same defect class as the `curl -X HEAD` probe in
read-back 8, found the same way (R-2026-09-21-42).

**DO NOT ADD A ZONE CACHE RULE TO MAKE `cf-cache-status` READ `HIT`.** Section 1
forbids it and this is the reason: a Cache Rule would make the **other** cache
answer, so the step would pass while proving nothing about `serveBedsCached`. That is
the false-green this step exists to avoid, not a workaround for it.

**Symptoms:**

- **The second block reads `miss`** — **compare the two `cf-ray` colo codes first.**
  Different codes: different data centres, an expected miss, re-run. Same code: a
  real miss inside one data centre, which is informative. Either way, **a single
  `miss` pair is neither a pass nor a finding.** Try up to **five** pairs. If every pair reads `miss`, that IS a finding: report it,
  and do not add a Cache Rule. The next diagnostic is the Function's log, which now
  prints `x-openbed-edge-cache=<state>` with its cause on every request — dashboard
  **Workers & Pages → the project → Logs → Live**, or `npx wrangler pages deployment tail`.
- **`x-openbed-edge-cache: nostore`** — the Function answered with a failure, so
  nothing was stored. Go to section 5's symptoms; the status line says which.
- **`x-openbed-edge-cache: read-error`** — the Cache API read threw. The response is
  still correct and the log above says what threw. Report it.
- **`x-openbed-edge-cache: unavailable`** — there is no Cache API in that
  environment. Not expected at the edge; report it with the URL.
- **No `x-openbed-edge-cache` line at all** — the Function is not answering. Either
  the deployment predates 2026-09-21, or `/beds.json` fell through to the SPA (section
  1's failure). Check `/version.json` names the commit you deployed.

**What this step does NOT prove, recorded so nobody assumes it:** that the Cache API
honours `stale-while-revalidate`. **It does not** — Cloudflare's Cache API reference
states `stale-while-revalidate` and `stale-if-error` "are not supported when using
the `cache.put` or `cache.match` methods". The header is still sent, and is still
correct, for browsers and any downstream cache. *(Until 2026-09-21 this paragraph
said the question was unverified. It is now answered, and answered against what the
code comment assumed.)*

> **SUPERSEDED 2026-09-21 (R-2026-09-21-42) — kept because the inference was wrong
> and the record should show that, not hide it.** This step previously recorded, of
> deployment `50a0ea4d`: *"`/beds.json` returns `HTTP/2 200` and `application/json`
> with NO `cf-cache-status` line at all — consistent with an inert Cache API."* It is
> **equally consistent with the Cache API working perfectly**: a `*.pages.dev` host is
> not a customer zone, so no zone-cache header is stamped there at all. The absence
> said nothing about the Function's cache either way. Two further corrections follow
> from the same reference paragraph:
>
> - **The Cache API is NOT inert on `*.pages.dev`.** *"Workers deployed to custom
>   domains have access to functional `cache` operations. So do Pages functions,
>   whether attached to custom domains or `*.pages.dev` domains."* The old claim took
>   a `*.workers.dev` fact and applied it to a Pages Function. This step still runs on
>   `openbed.ng`, because the EVIDENCE gate is worded that way — **but not for the
>   reason previously given here.**
> - **So run this step on the `*.pages.dev` production host too**, once, right after
>   the `openbed.ng` run:
>   `https://openbed-public-dashboard.pages.dev/beds.json`. Same artifact, same
>   environment variables, no extra deploy. **Predicted: it reads `hit` exactly as the
>   custom domain does.** That is a prediction from documentation, and the run is what
>   turns it into a measurement. **It is not part of the EVIDENCE gate** — it settles
>   a premise four documents repeat.


## 7. The rate limit — a zone WAF rule, not code. GATED by section 4

In the `openbed.ng` zone's **WAF rate-limiting rules** (menu path not observed, so not stated): one rule
matching **URI Path equals `/beds.json`**, counting by IP, with a threshold that a
client polling every 30 seconds can never reach. There is nothing in code and
nothing in `wrangler.toml`: the Rate Limiting binding is a Workers feature, absent
from the Pages Functions binding list (R-2026-09-17-12).

**Record the rule's scope with it — all five, because each is a way it could be
over-trusted (method note 12):**

1. It covers **HTTP requests to `/beds.json` on the `openbed.ng` zone** — nothing
   else.
2. It **cannot see the Supabase Realtime websocket**, which never transits this
   zone; it is a different origin entirely. **Since migration 018 there is nothing
   on that websocket to see for these tables** — 018 removes all three mirrors from
   the `supabase_realtime` publication, so an anonymous subscriber receives no
   events from them. **MEASURED on hosted 2026-09-22 after the apply**
   (R-2026-09-22-52): the publication exists and is empty, `(0 rows)`. Until that
   apply this sentence was true of the repository and not of the database. The
   caveat is kept because it is true of the RULE, and because a table published
   again later would restore the exposure silently.
3. Its counters are **per Cloudflare location, not global**.
4. It **does not bound accumulation**: paging within the limit still yields a
   series over time. **The boundary is Bundle 2's revoke. This is a throttle.**
   *(Restated 2026-09-22, R-2026-09-22-52: **that revoke is now in force on
   hosted**, applied 2026-09-22 05:40:40 UTC. Until then this note read "018 is
   merged; the revoke takes effect on the HOSTED APPLY, not on the merge. Until
   that apply is recorded in the Supabase runbook, the boundary is not in force and
   this line still describes an unmet condition." The condition is met. **The rule
   is still a throttle and still bounds nothing** — that half was never about 018.)*
5. **A 10-second window cannot address accumulation at all** (R-2026-09-19-22 C2). A
   client polling every 30 seconds, the cadence `pollCadenceSeconds` itself
   advertises, makes at most one request per window, so it never trips the rule at
   any threshold. The rule stops burst scraping of a document that is already public
   and already cached at the edge. Against accumulation it does nothing.

**Why this route gets the zone's only rule** (R-2026-09-19-22 C3). With one rule,
the cheaper false positive wins it. Here a false positive briefly denies a member of
the public a bed-availability page. On a hostname carrying ward traffic, it would
deny a ward nurse a status update, the failure this product exists to prevent. That
second harm is prospective: no publish screen exists yet.

**The parameters (R-2026-09-19-21). Each line says what kind of claim it is.**
- **DOCUMENTED** on Cloudflare's rate-limiting-rules pages, read 2026-09-19 (overview
  and availability table, request rate calculation, rule parameters). On Free:
  - the counting characteristic is **IP**, with no other available;
  - the period is **10 seconds**;
  - the mitigation timeout is **10 seconds**;
  - counters are **per data centre, not global**;
  - some excess requests can pass before enforcement, because counters update with
    a delay;
  - **ONE rule per zone**, whose expression may use Path and Verified Bot. So this
    rule is the zone's only one: another hostname on the zone cannot get its own
    rule on Free. Rules per zone by plan, from the same table: Free 1, Pro 2,
    Business 5, Enterprise 100.
- **NOT CONFIRMED, and WITHDRAWN by Cowork:** "action is Block; no Log-only or
  Managed Challenge action". Its source was a tutorial's recommended setting, not
  an availability matrix (method note 20). No page read lists actions by plan, and
  the parameters page implies that Free can use challenge actions. **Record which actions the dashboard actually offers you**
  when you create the rule, and choose **Block** if it is available.
- **CHOSEN, not documented: 60 requests per 10 seconds per IP.** A legitimate
  client polls every 30 seconds (`pollCadenceSeconds` in
  `packages/fixtures/snapshot-shape.json`, and `s-maxage=30`), so it makes at most
  one request per window. At 60 per window, about 180 simultaneous pollers can share
  one address before it blocks.
- **Why the headroom is not generosity.** Nigerian mobile networks use carrier-grade
  NAT heavily, and a hospital or a carrier can put hundreds of legitimate users
  behind one address. A threshold tight enough to stop a determined scraper would
  block a whole network of real users. It must survive CGNAT, so it **cannot** be
  tight enough to be a boundary.

**After deploying, watch Security Events. If legitimate traffic trips the rule,
RAISE THE THRESHOLD — DO NOT REMOVE THE RULE.** Removing it is the tempting move at
2am, and it takes the throttle with it. Assume no observation period: the rule
blocks from the moment it deploys unless the dashboard shows you a log-only action.

**Demonstrate it rejecting:** set a temporarily low threshold, send requests past
it, and observe **HTTP 429** from the edge; then restore the real threshold.

**THREE THINGS THIS DEMONSTRATION DOES NOT ESTABLISH (R-2026-09-21-40). They are
named because a 429 is persuasive and narrow:**

1. **A 429 does not say WHICH rule fired.** Cloudflare returns 429 from DDoS
   protection, from Bot Fight Mode and from any other zone mitigation. Seeing one
   proves something throttled you, not that your `/beds.json` rule matched.
2. **The scope claim has no negative control.** This runbook states the rule
   "covers HTTP requests to `/beds.json` on the `openbed.ng` zone — nothing else",
   and a rule mis-scoped to the whole zone produces an identical 429. **Send the
   same burst at a DIFFERENT path on the same zone and confirm it is NOT limited.**
   Without that second reading the scope sentence is untested, and a zone-wide rule
   on a hostname that will carry ward traffic is the exact harm the rule's placement
   exists to avoid.
3. **"Then restore the real threshold" has no read-back.** Nothing here verifies
   the restore happened. **Re-read the rule's threshold in the dashboard after
   restoring and report the value**, because a forgotten low threshold is a live
   outage that no other step in this document would catch.

**If your plan does not permit the rule, report it unmet and leave it unmet**
(R-2026-09-17-12 E). Do not substitute a Durable Object limiter or move the
deployment to Workers: the control is not load-bearing, and both were rejected
with their reasons recorded.

---

## 8. Delete `SUPABASE_URL` from the Pages project — dead config. GATED by section 5

**Performed on `openbed-public-dashboard`, Production, 2026-09-23** (R-2026-09-23-69):
gate passed on Cowork's reading, variable deleted by the founder, redeploy
`ac07baaa` from `1d084a4`, section 5 re-read 200 by Cowork. The procedure below stays
as written, for any other project and for Preview.

**It is not needed, and it is not harmful; it is MISLEADING.** Nothing on the
`/beds.json` path has read it since `R-2026-09-22-59`: the origin is tracked in
`packages/origins/origins.json` and chosen from the request's hostname. A variable
left in a project's environment reads to the next person as configuration that
matters, and the next person may be the one debugging a 502 at 4am.

**It is NOT part of section 2.** Section 2 is "set these". A deletion is a different act
with a different precondition, and folding it in there would make it read as
optional tidying.

### The gate, and why it is this one

**Do not touch the variable until you have, IN THIS SESSION, run section 5's block
against `https://openbed.ng/beds.json` on a deployment created from a commit that
contains `packages/origins/origins.json`, and read back in that output:**

- `HTTP/2 200` (or `HTTP/1.1 200`),
- `content-type: application/json; charset=utf-8`,
- and a body beginning `{"v":`.

**That 200 is the evidence that the Function is ALREADY taking its origin from the
tracked file.** If it were still reading `SUPABASE_URL`, deleting the variable
would break it — and the 200 you are about to rely on would have been the
variable's doing rather than the code's.

**The first line waits for the STATUS LINE you read in section 5** (e.g. `HTTP/2 200`).
**The second waits for the COMMIT `/version.json` reported** for that same
deployment. Paste each and press return; neither is echoed anywhere.

**NO `exit` IN THIS BLOCK, deliberately.** Every fence in this runbook is PASTED
into an interactive shell, and `exit` there closes the terminal rather than
stopping a script. It prints one verdict instead, and the verdict is the gate.

```bash
read -r BEDS_STATUS; read -r DEPLOYED_COMMIT
```

Paste the line above on its own, and give it its values at their prompts, in the order this step lists them. Then paste:

```bash
OK=1
case "$BEDS_STATUS" in *200*) ;; *) OK=0 ;; esac
git merge-base --is-ancestor "$DEPLOYED_COMMIT" HEAD 2>/dev/null || OK=0
git cat-file -e "$DEPLOYED_COMMIT:packages/origins/origins.json" 2>/dev/null || OK=0
[ "$OK" = 1 ] \
  && echo "PROCEED: $DEPLOYED_COMMIT served /beds.json with 200 and carries the tracked origin." \
  || echo "STOP: not both of (section 5 read 200) and ($DEPLOYED_COMMIT carries packages/origins/origins.json). Delete nothing; deploy a commit that carries it, re-run section 5, then come back."
unset BEDS_STATUS DEPLOYED_COMMIT
```

**The block asks you to paste values in, deliberately.** A step whose first act is
to consume an observation cannot be performed before the observation exists.

### Then delete it, and re-observe — this half is load-bearing

1. In the Pages project's environment settings, **Production**, delete
   `SUPABASE_URL`. **Leave `SUPABASE_SERVICE_ROLE_KEY` exactly as it is.**
2. **Redeploy** through section 3, `--branch main`. This is not optional and it is not
   caution: section 2 records, OBSERVED 2026-09-20, that variables bind when a
   deployment is **created**. **Deleting the variable and seeing a 200 from the
   deployment that is already running proves nothing at all** — that deployment
   bound its environment before you touched it.
3. **Re-run section 5's block** against `https://openbed.ng/beds.json`. It must again
   read `HTTP/2 200`, `application/json; charset=utf-8` and a body beginning
   `{"v":`, **from the deployment created after the deletion**.

### What a failure means, by exact value

- **`500, SUPABASE_SERVICE_ROLE_KEY is not set in the Function environment`** — the
  wrong variable was deleted. Restore the secret key and redeploy.
- **`502, the origin rejected the snapshot read (HTTP 4xx)`** — the tracked origin
  is wrong. That is a repository change and a redeploy, **not** a reason to put the
  variable back.
- **Anything other than the three values in item 3 above** — stop and report the
  output. Do not re-add the variable to make a symptom go away: if re-adding it
  changes anything, something still reads it and `R-2026-09-22-59 B3` is not true,
  which is a finding rather than a fix.

---

## Reporting back

For each step: done or not done, and the **observed** lines — the cutover from the
custom-domain step, the three headers and body prefix from the edge-headers step,
**all three `x-openbed-edge-cache` lines from the cache step** (the two inside 30
seconds and the one after 40), and the 429 from the rate-limit step. The edge-headers and cache-hit steps together, on the custom
domain, are the deployment report Bundle 2 waits on.

**NAME THE DEPLOYMENT ITSELF — four things, every time (added 2026-09-20; the
fourth added by R-2026-09-20-30, which also made it a READING):**

1. **Which artifact** was deployed — the Pages project and the deployment id or URL
   wrangler printed.
2. **From which commit** — the SHA of the working tree it was uploaded from, read
   back from `git rev-parse HEAD`, never composed or abbreviated by hand.
3. **By which command** — the verbatim invocation, including `--branch`.
4. **That the commit is on `main` — READ, not asserted.** The build stamps
   `/version.json` (`scripts/stamp_build.mjs`), so this is the deployed artifact
   naming its own source rather than anyone remembering which tree was uploaded.

   **Read-backs 4, 6 and 8 and the serve-time stamp are ONE script run, not pastes**
   (R-2026-09-23-70, the H4 note: three paste failures in one day, one of them a
   `read -r` that consumed the next pasted line and turned a good deploy into a false
   STOP). From the deploy checkout you deployed from, before refreshing it, with the
   deployment URL wrangler printed in place of `HASH`:

   ```bash
   bash scripts/readback_pages.sh https://HASH.openbed-public-dashboard.pages.dev
   ```

   It prints one line per check, each `ok` or `WRONG` with the value it must have,
   under a heading per read-back, and ends with exactly one verdict: **`PASS:`
   (exit 0)** or **`STOP:` (exit 1)**. Paste the whole output back. `ERROR:` with
   exit 2 means a check could not run, which is neither verdict. Run with no URL, or
   a non-https one, it STOPs before sending anything.

   **Stop condition — all four, and each is a positive value, not an absence
   (R-2026-09-21-40):**

   - the response **begins `{`**, not `<`. A missing `version.json` is answered by
     the SPA's `index.html` with a **200** — the same fallback that made
     `/robots.txt` look fine before 2026-09-20, and `version.json` sits in the same
     `public/` directory. **HTML here is a failed deployment, not a formatting
     quirk.**
   - `"commit"` **equals** the checkout's HEAD, which the script's heading prints. A
     stale `version.json` cached from an earlier deployment otherwise passes.
     **Run it immediately after the deploy, from the checkout you deployed from**, and
     the two agree. Run it after that checkout has been refreshed and `main` has moved
     on, and they differ for an innocent reason — observed 2026-09-21, when the
     artifact read `4803d20` and the checkout had already advanced to `cf8bcd9`. **In
     that case the `read-back 4 commit` line reads WRONG; compare the commit it read
     against the commit you deployed from**, and say that you did.
   - `"dirty": false`, stated positively.
   - the ancestor check reads **exit 0**. Exit 1 means NOT on `origin/main`; anything
     else means the check did not run, and the script stops with `ERROR:` instead of
     a verdict.

   - **`"dirty": true` means the deploy wrapper was BYPASSED** (R-2026-09-20-31 A4).
     The wrapper refuses a dirty tree, so a dirty stamp on a DEPLOYED artifact is not
     a tidiness problem: it says a control was circumvented, and that the artifact
     matches no commit. Report it as a failed deployment, say how the deploy was run,
     and deploy again from a clean tree through the wrapper.
   - **Why the ancestor check is here at all.** This clause's own closing paragraph
     says the report "makes visible the case where what is running was never
     reviewed, because the commit will not be an ancestor of `main`" — and until
     2026-09-21 the clause named that property and supplied **no operation that
     decides it**. `scripts/deploy_pages.sh` runs the check before upload, but this
     clause exists for the case where the wrapper was bypassed, which is exactly the
     case where its check did not run.

**AND READ BACK FOUR THINGS FROM THE DEPLOYED SITE (R-2026-09-20-31 C; a fourth
added by R-2026-09-21-W A6).** This
deploy is what closes the empty-city hazard, and the only evidence so far that the
empty state reads correctly is a CI assertion over what the CODE produces. **That
proves the code, not the artifact** — the same reason the cache headers are observed
from the edge rather than from the origin. Fetch each, and paste what came back:

5. **The rendered empty state, in the words a visitor sees.** Open the deployment URL
   and copy the sentence on the page. It must say that no facility has joined and
   that this is **not** a report that beds are unavailable. **An empty list, a bare
   zero, or a blank panel is a FAILED deployment**, whatever the build said.
5b. **THE RENDERED OUTAGE STATE — the other half of read-back 5, and it is
   reproducible on demand rather than only during a real outage (R-2026-09-21-44).**
   Until 2026-09-21 this path rendered invented ward rows with invented bed counts,
   both marked accepting. It now renders one sentence and no list. **How to force it
   on the real deployment, in a browser, in about ten seconds:**

   1. Open the deployment URL with DevTools on the **Network** tab.
   2. Right-click any request → **Block request URL** → enter `*/beds.json`.
      (Firefox: the shield/block icon on the request. Safari: use the offline
      throttle instead — it blocks everything, which is a coarser but valid version.)
   3. Reload.

   **Stop condition — the page must say all four:** that live bed information
   **cannot be loaded**; that this is **NOT a report that beds are unavailable**; that
   **the page keeps checking and will update by itself, but you should not wait for
   it**; and **112 / 767**. Copy the sentence verbatim. **It must read exactly:**

   > Live bed information can't be loaded right now. This is NOT a report that beds are
   > unavailable — we cannot see anything either way. This page keeps checking and will
   > update by itself, but do not wait for it: call the facility directly, or 112 / 767
   > in an emergency.

   *Restated 2026-10-07 (R-2026-10-07 GJ). Until then this read "the page must say all
   three: that live bed information **cannot be loaded**; that this is **NOT a report
   that beds are unavailable**; and **112 / 767**. Copy the sentence verbatim", and the
   sentence read "... we cannot see anything either way. Call the facility directly, or
   112 / 767 in an emergency." The page now recovers by itself (5c below), so the
   sentence says so, and says not to wait for it. The test that holds this wording
   character for character is `tests/compliance/dashboard_empty_state.test.ts`.*

   **FAILED, whatever the build said, if ANY of these appear:** a bed count, a ward
   category **in words or as a code** (`Emergency (A&E)`, `Adult ICU`, `A_AND_E`,
   `ICU_ADULT` or any other), a facility name, or a list item of any kind. The page
   shows words, not codes, since R-2026-09-23-68 C, so a ward on this page would
   appear as its words from `packages/labels/public-labels.json`. **Those are the defect this read-back exists to catch, and
   they were live on the public domain until 2026-09-21.**

   **Do not unblock the URL yet, and do not reload: 5c starts from this state.**
   *(Until 2026-10-07 (R-2026-10-07 GJ) this line read "Unblock the URL afterwards.")*

5c. **THE OUTAGE RECOVERS BY ITSELF — the second half of read-back 5b, run from the
   state 5b leaves you in (R-2026-10-07 GJ).** Until GJ a first-load outage never
   retried: polling started only after a successful load, so a visitor who opened the
   page during a blip saw the notice until they happened to reload. The page now keeps
   polling through an outage, on the poll cadence (`POLL_CADENCE_SECONDS`, 30 s today,
   from `packages/fixtures/snapshot-shape.json`), and the first good answer replaces the
   notice with the real snapshot. **Start from 5b's end state: `*/beds.json` still
   blocked, and the outage notice showing.**

   1. In DevTools, **unblock** `*/beds.json` (remove the block rule; Safari: turn the
      offline throttle off). **Do NOT reload.**
   2. Start a timer at that moment.
   3. **Wait up to one poll plus 10 s** — 40 s today. Do not touch the page. If the
      Network tab is open it shows the `beds.json` request the page makes by itself.

   **Stop condition — the real snapshot must replace the notice, with no reload, within
   that wait:** the outage sentence gone, and in its place whatever the snapshot holds.
   While no facility is public (hosted on 2026-10-07: none), that is read-back 5's sentence,
   "No facility has joined OpenBed yet", and no list. Once one is, it is at least one
   facility name with its **Call to confirm beds** link and its ward lines. **Record the wait you observed**, in seconds
   from unblocking to the snapshot appearing, in what you paste back. It falls somewhere
   between 0 and the cadence plus the request's own time, because the page asks on its own
   schedule and not when you unblock; a figure near the top of that range is normal.

   **FAILED, whatever the build said, if ANY of these:** the notice is still showing after
   one poll plus 10 s with no reload; the main area is blank at any point; or a bed count
   or a ward appears while the notice is still on screen. A page that does not recover on
   its own is the defect GJ closed.

   Nothing to restore afterwards: the URL is already unblocked.

   *Restated 2026-10-07 (R-2026-09-30-211 GK). Until then the stop condition read "the real
   snapshot must replace the notice, with no reload, within that wait: at least one facility
   name with its **Call to confirm beds** link and its ward lines, and the outage sentence
   gone." Hosted holds no facility, so a correct recovery there shows read-back 5's sentence
   and no name, and the old wording would have read FAILED on a page that recovered. The
   wording came in with the pull request that made the page recover (#127) and was not
   read against an empty register until the read-back came due.*

   **5b and 5c were run on the live page on 2026-10-10, before that day's deploy, and read
   PASS** (the founder's, relayed by Cowork; see the run record of that date below). Until
   then 5c had never been run on hosted and 5b not since GJ, by the founder's decision on
   2026-10-07.

   *Restated 2026-10-10 (R-2026-09-30-217 GP). Until then this paragraph read: "**5c has
   NOT BEEN RUN on hosted, and 5b not since GJ. Both are OWED** (2026-10-07; see the run
   record below). They are gated to facility one's hosted run, and the gate is a line at
   step 3b of `docs/runbook-supabase-project-creation.md` section 12.4."*

6. **`X-Robots-Tag`, `Content-Type` AND THE STATUS on `/beds.json`, READ WITH A
   GET.** Paste the header lines **and the body prefix**. They must read
   **`HTTP/2 200`** (or `HTTP/1.1 200`), `application/json; charset=utf-8` and
   `noindex, nofollow`, and the body must begin `{"v":`.

   **THE STATUS LINE IS NOT OPTIONAL, and leaving it out was a defect in this read-back
   (R-2026-09-21-40).** `failure()` in `packages/snapshot/src/serve.ts` emits
   **exactly** `content-type: application/json; charset=utf-8` and
   `x-robots-tag: noindex, nofollow` on every refusal it builds. So a **500**
   (`SUPABASE_SERVICE_ROLE_KEY is not set` — it was `SUPABASE_URL is not set` until
   R-2026-09-22-59 removed that variable), a **502** (the origin refused the credential) and a
   **503** (no snapshot row) all satisfied the two values this read-back used to name,
   verbatim. The status line was printed and the prose never said what it must read,
   so a reader pasting output and ticking the box could certify a broken deployment.
   That is the shape narrated four paragraphs below about `-I` — committed in the
   same change that narrated it.

   These are the script's `read-back 6` lines (under read-back 4 above). It runs on
   the `*.pages.dev` alias, so it does not reuse the custom-domain variable set in the
   edge-headers step above.

   The body read is the second half of the same guard: **an `{"error":` body is a
   failure whatever the status line said**, and `-o /dev/null` alone can never see
   it. Section 5 has carried that rule since 2026-09-20; this read-back did not.

   **This read-back said `curl -sSI` until 2026-09-21, and `-I` sends a HEAD.** At that
   moment `/beds.json` had no HEAD handler, so the HEAD was answered by the SPA
   fallback: the step read `content-type: text/html` and the site-wide
   `x-robots-tag: noindex` off the wrong response entirely, and a reader ticking the
   box would have certified a header the Function never sent. A probe that reports
   success for a reason unrelated to what it guards — the shape this project keeps
   finding. Fixed here, and read-back 8 is what stops it recurring silently.

7. **`/robots.txt` returning ROBOTS CONTENT, not the SPA fallback.** **Since
   2026-09-26 this is in the script** (R-2026-09-25-119 CU-5 c): its `read-back 7`
   lines fetch `/robots.txt` as a browser, on the deployment URL AND on `openbed.ng`,
   and each must equal this checkout's `apps/public-dashboard/public/robots.txt`
   **byte for byte**. On 2026-09-25 Cloudflare's zone-wide managed robots.txt was
   prepending its own `Allow: /` block on `openbed.ng` only (CU-4 b), which a
   paste-and-read of the deployment URL could never see. *Restated 2026-09-26.* Until
   then this read: "Fetch it and paste the body. Before 2026-09-20 that path returned
   the site's `index.html` with a 200, which tells a crawler nothing, so this is
   fetched and read rather than inferred from the file being in `dist`."
8. **GET AND HEAD MUST BOTH RETURN THE FUNCTION'S OWN VALUES on `/beds.json`.** These
   are the script's `read-back 8 GET` and `read-back 8 HEAD` lines (under read-back 4
   above); it checks each method against the exact values, never the two against
   each other.

   **Stop condition — these exact values for BOTH methods:**

   - `HTTP/2 200` (or `HTTP/1.1 200`)
   - `content-type: application/json; charset=utf-8`
   - `cache-control: public, s-maxage=30, stale-while-revalidate=300`
   - `x-robots-tag: noindex, nofollow`

   **"THE TWO AGREE" IS NOT THE STOP CONDITION, AND SAYING SO WAS A DEFECT
   (R-2026-09-21-40).** Measured on 2026-09-21: a path with **no Function at all**
   (`/nonexistent-path`) returns `text/html` for GET **and** HEAD — the SPA fallback
   is perfectly consistent across methods, so **a parity test passes on a route that
   lost its Function entirely**. Two `500`s likewise agree on every header
   `failure()` sets. And this read-back used to grep `^cache-control` while naming **no
   expected value for it**, so `no-store` — the failure header — passed.

   **`text/html` on either is a FAILED deployment**, and specifically means that
   method fell through to the SPA fallback. Some crawlers and monitors issue HEAD, so
   a route that answers differently by method hands them an untagged HTML document
   where a `noindex, nofollow` JSON one was intended.

   **THE HEAD LEG USES `-I`, NOT `-X HEAD`, and the difference is not cosmetic.**
   `curl -X HEAD` overrides the method string but leaves curl expecting a body, so
   against a **correct** HEAD response — headers, `content-length: 135`, no body — it
   fails with `curl: (18) transfer closed with 135 bytes remaining to read`.
   Measured 2026-09-21: **`-X HEAD` failed 8 of 8 runs; `-I` passed 8 of 8.** The
   trap is the direction of the failure: **`-X HEAD` returned exit 0 against the
   PRE-FIX artifact**, because the SPA fallback sent a real body for curl to consume.
   **The probe worked only while the defect it guards existed.**

   **THIS STEP HAS BOTH HALVES DEMONSTRATED (R-2026-09-21-40 addendum), and they are
   recorded because a probe nobody has seen fail is not evidence:**

   - **PASSES** against the fixed artifact — deployment `50a0ea4d`, commit
     `4803d20a3e6c74ae434a464e65575a50f44bdb63`: both methods returned
     `application/json; charset=utf-8` and `noindex, nofollow`.
   - **REPORTS THE DEFECT** two ways. Against the pre-fix artifact `d9b7669e`
     (commit `50c638e`), GET returned `application/json` and HEAD returned
     `text/html`. Against `/nonexistent-path` on the fixed artifact, **both** returned
     `text/html` — which is why the stop condition above is absolute values rather
     than agreement.

   **THE SERVE-TIME STAMP (added 2026-09-23 with the read-back script; the header
   arrived with R-2026-09-23-68 A's polling).** The script's last block reads
   `/beds.json` twice, 5 seconds apart, and each `x-openbed-served-at` must be an ISO
   time ending `Z`, with **the second later than the first**. A value that does not
   advance means the page is being answered from something other than the Function.
   Until this date the check existed only in a hand-over, with no block here to run.

   **Also in the script, since 2026-09-26** (R-2026-09-25-119 CU-5): the page `/`,
   fetched as a browser on the deployment URL AND on `openbed.ng`. Its CSP,
   Referrer-Policy and nosniff must be what this checkout's
   `apps/public-dashboard/public/_headers` sets, and every `<script>` it carries must
   be this host's own. An inline script or another host's reads WRONG, which is how
   Cloudflare Web Analytics' injected beacon would now be caught. Read-back 7 is in the
   script too (above).

   **Also in the script, from the design pass's D1** (R-2026-09-26-124; the favicon by
   R-2026-09-26-122 CX-3):
   - `/favicon.ico` on the deployment URL AND on `openbed.ng` must equal this
     checkout's `apps/public-dashboard/public/favicon.ico` byte for byte, and its
     content-type must not be `text/html`. Until D1 that path was answered by the SPA
     fallback with `200 text/html`.
   - the stylesheet the page links, and the first woff2 font it names, which must be
     served as exactly `font/woff2`. A font served as anything else fails silently
     under `X-Content-Type-Options: nosniff`.

   Their first run against hosted is the first dashboard deploy after D1 merges.
   *Restated 2026-09-26 (R-2026-09-26-129):* that run happened on 2026-09-26, at `5be63d4`,
   and read PASS. It is recorded under the run records below.
   **The browser check after that deploy** (the kickoff's D1, in a fresh private
   window with DevTools open): the console shows no error and no CSP violation, and
   the Network tab, filtered to `woff2`, shows the fonts loading from `openbed.ng`
   itself, never another host.

   **Not in the script:** in a browser, read-backs 5 and 5b above and the polling check (`openbed.ng` with DevTools on the Network tab filtered to
   `beds.json`, **Disable cache left unticked**, two minutes with no reload: at least
   four rows about 30 s apart, each 200, none from disk or memory cache). *Restated
   2026-09-26:* until then this list began "read-back 7, which fetches `/robots.txt`
   and reads its body;".

   **A crawl check, by hand, and not in the script** (R-2026-09-30-218 GQ, Addendum 2): request
   `https://openbed.ng/` with a Googlebot user agent, for example
   `curl -sI -A "Googlebot/2.1 (+http://www.google.com/bot.html)" https://openbed.ng/`, and the
   status must not read 403. **This does not prove the real Googlebot is allowed:** a request that
   carries Googlebot's name is not Googlebot, and only Cloudflare's Security Events and Search
   Console show what the real crawler meets. Nothing in this repository runs this check.

   **Run on 2026-09-25, from the deploy checkout at `dd59c7f`** (R-2026-09-25-119 CU-3;
   the founder's decision, the founder's terminal and browser, read back by Cowork):
   - **Found first:** `openbed.ng` was still serving `2e62579`, built
     2026-09-23T18:46:32Z. That is before PR 3.4b-app B (`f7407bd`), which added
     `apps/public-dashboard/public/_headers`. **So until this deploy the live public
     page served NO Content-Security-Policy**, Referrer-Policy
     `strict-origin-when-cross-origin`, and was 11 files behind `main`. The tracked
     file, the build and `tests/compliance/security_headers.test.ts` were all correct;
     what was live was simply older than them.
   - **Deployed** `https://d78e602d.openbed-public-dashboard.pages.dev`, with the
     Functions bundle.
   - **`readback_pages.sh`: PASS.**
     - Read-back 4: commit `dd59c7f`, dirty false, ancestor 0.
     - Read-back 6: 200, JSON, noindex, nosniff, body `{"v":12461,"wards":[],"facilities":[],…}`.
     - Read-back 8: GET and HEAD exact.
     - The page: CSP `default-src 'self'; connect-src 'self'; …`, no-referrer, nosniff.
     - The serve-time stamp advanced, `22:18:26.726Z` to `22:18:32.095Z`.
   - **Cowork:** `openbed.ng/version.json` reads `dd59c7f`, the CSP is present, and there
     is no beacon.
   - **Read-back 5, on `openbed.ng`:** "No facility has joined OpenBed yet, so there is
     nothing to show. This is NOT a report that beds are unavailable — no hospital has
     told us anything either way. Call the facility directly, or 112 / 767 in an
     emergency."
   - **Read-back 5b,** with `*/beds.json` blocked in DevTools: "Live bed information
     can't be loaded right now. This is NOT a report that beds are unavailable — we
     cannot see anything either way. Call the facility directly, or 112 / 767 in an
     emergency." No counts.
   - **The polling check,** about 3 minutes with Disable cache unticked: 7 `beds.json`
     rows, each 200, about 30 s apart, all from the network (0.7 kB), none from disk or
     memory cache.
     - One request failed with `net::ERR_CONNECTION_CLOSED` (10 ms, `fetchSnapshot`),
       and the next poll recovered. Read as the founder's connection, not the site.

   **Run on 2026-09-26, from the deploy checkout at `5be63d4`** (R-2026-09-26-129 DE-1;
   the founder's terminal output and browser, read back by Cowork). This is the first
   deploy after the design pass's D1 (#87):
   - **The checkout:** the deploy checkout (`DEPLOY_TREE`), detached at `origin/main`
     `5be63d4bf6d3a12f647e295bbcef1924f883a334`; `npm ci` reported 0 vulnerabilities.
     `deploy_pages.sh` read the tree clean, and the stamp read back as `5be63d4`, clean.
   - **Deployed** `https://f56ae2af.openbed-public-dashboard.pages.dev`, 12 files. There
     was no 429 at `GET /accounts`, so the wrangler-429 trigger ("a second occurrence")
     has not fired.
   - **`readback_pages.sh`: PASS.**
     - Read-back 4: commit `5be63d4`, dirty false, ancestor exit 0.
     - Read-backs 6, 7 and 8.
     - The page's CSP, Referrer-Policy and nosniff on the deployment and on
       `openbed.ng`.
     - The scripts on both hosts: one, `/assets/index-dq35X8iN.js`, the host's own.
     - **The favicon on both hosts,** byte for byte the tracked icon, served as
       `image/vnd.microsoft.icon`.
     - **A self-hosted font:** 6 woff2 named, the first `public-sans-latin-400`, 200,
       `font/woff2`.
     - The serve-time stamp advancing.
   - **The browser check** (the founder's word, 2026-09-26): all checks passed on
       reviewing the site and the console.
   - **CLOSED by this run:** the open item that the read-backs' custom-domain and script
     checks (R-2026-09-25-119 CU-5) and D1's favicon and font checks had not yet run
     against hosted.

   **Run on 2026-09-27, from the deploy checkout at `3623d2b`** (R-2026-09-27-139 DO-1 b;
   the founder's terminal output, read back by Cowork). The deploy after P (#90), which
   carries the privacy notice at /privacy:
   - **Deployed** `https://963e53f5.openbed-public-dashboard.pages.dev` from `3623d2b`,
     the stamp clean; 6 files uploaded and 9 already present. No 429 at `GET /accounts`.
   - **The first `readback_pages.sh` read STOP, on one line:** `openbed.ng privacy
     scripts` read WRONG. That is the privacy notice's "carries no script" check, on the
     custom domain.
     - **The cause, read by Cowork from the live HTML:** the `openbed.ng` zone's Email
       Address Obfuscation (Scrape Shield) had rewritten every address on the custom
       domain's /privacy into a "[email protected]" link, and injected Cloudflare's
       email-decode.min.js from its /cdn-cgi/scripts/ path. The `pages.dev` host was
       clean, because a zone setting applies on the custom domain only.
     - **The fix:** the founder turned Email Address Obfuscation OFF for the `openbed.ng`
       zone. Nothing was redeployed.
   - **The re-run of `readback_pages.sh`: PASS on every line, on both hosts.**
   - A third zone setting changing what the custom domain serves, invisible from the
     deployment URL, the same shape as CU-4's two. It was caught by a read-back, as
     CU-5 made them able to, and not by a visitor.

   **Run on 2026-10-07, from the deploy checkout at `f0d0ba72f7e9f429c0bd5cbddc20626a68cc53b0`**
   (R-2026-09-30-210 GJ, recorded by R-2026-09-30-211 GK; #127's merge, the page that never
   goes blank and recovers by itself; the founder's terminal output, relayed by Cowork; the
   implementer read none of it). The checkout is ~/Desktop/OpenBed-NG-deploy, the command
   `bash scripts/deploy_pages.sh --branch main public-dashboard`:
   - **The stamp read back as `f0d0ba7`, clean.** Deployment `1413fe3b`.
   - **`readback_pages.sh`: PASS on every line, on both hosts:** read-backs 4, 6, 7 and 8,
     the headers and scripts, the favicon, health, privacy, About and How it works, the font,
     and the serve-time stamp. `openbed.ng` serves `/assets/index-BD2N8cOl.js`.
   - **Read-backs 5b and 5c were NOT RUN, by the founder's decision. The hosted recovery is
     therefore unobserved.** What is established about the page's recovery rests on the
     tests in the repository (`tests/compliance/dashboard_never_blank.test.ts` and its
     anti-vacuity file) and not on a reading of the deployed page.
   - **OWED, and gated to facility one's hosted run, alongside step 3a of the Supabase runbook's 12.4** (the gate is a
     line at step 3b of `docs/runbook-supabase-project-creation.md` section 12.4, and a
     TRIGGER row in the decision record's deferred-items register). It closes on a record
     of the 5b reading, the 5c reading and the wait observed.
     **Closed 2026-10-10 (R-2026-09-30-217 GP): the record is the run below.**

   **Run on 2026-10-10, from the deploy checkout at `8e5c53b32a586403906fdd5043360cac74f92fe2`**
   (R-2026-09-30-217 GP; #133's merge, public search and "Near me" with privacy notice 1.2).
   **Everything in this record is the founder's, relayed by Cowork, unless a line says
   otherwise; the implementer observed none of it.** The command was
   `bash scripts/deploy_pages.sh --branch main public-dashboard`:
   - **Before the deploy, on the live page: read-backs 5b and 5c, PASS** (step 3b of
     `docs/runbook-supabase-project-creation.md` section 12.4).
     5b showed the outage sentence word for word, with no facility, ward or count, and with
     both `beds.json` calls blocked. 5c recovered with no reload in **9 s** (the wait
     observed), showing Iduna's card, its call link and three ward lines.
   - **Three attempts failed before upload, and nothing was uploaded.** `GET /accounts`
     answered 429 (Ray ID `a48466b51d3df9bd-LOS`). Then, with `CLOUDFLARE_ACCOUNT_ID` set,
     `POST /pages/assets/check-missing` answered 429 twice (Ray IDs `a484737148fa2727-LOS`
     and `a48485e9eec195f6-LOS`), once on home Wi-Fi and once on a phone hotspot.
   - **The fourth attempt, through a VPN whose trace read colo=LHR and loc=GB, uploaded:**
     8 files uploaded, 9 already present. Deployment `ed6e258e`; the stamp read back clean.
   - **The cause, as ruled (GP-2):** Cloudflare's Lagos edge answering API calls from
     Nigerian networks with an HTML 429. It is not the `GET /accounts` call, which setting
     the account id skips without fixing. That closes the wrangler-429 trigger
     (R-2026-09-25-119 CU-1), and `scripts/edge_guard.sh` is the guard added in the same
     change. *Evidence kind of the cause: relayed. The four attempts cannot tell the
     client's country from the colo, since both changed together. The records show a 429
     that cleared on a third attempt in the same sitting (admin, 2026-09-25), so the 429
     is intermittent and the guard's refusal is not; that is the ruling's design.*
   - **`readback_pages.sh`: PASS on both hosts.** The privacy notice reads "Version 1.2" on
     both hosts, `openbed.ng` serves `/assets/index-DGAgb-UK.js`, and the facility-flags
     section printed no FLAG line. *Evidence kind of the bundle name, mine: a build of this
     tree on 2026-10-10 names the same file, which shows the code builds that bundle and
     not what is served.*
   - **Handset check, PASS, on one Android and one iPhone:** "Near me" allowed, denied and
     in airplane mode; the copied link carries ward and area only.
   - **Notice 1.2 went live with "Near me" in this one deploy**, as ordered; its first
     publication date, 2026-10-10, is in `docs/legal/README.md`.

   **Run on 2026-10-10, from the deploy checkout at `4b2b6014edf2b9df7619fb585cde83fba8b97e60`**
   (R-2026-09-30-219 GR; #136's merge: the deep-link fix, the sitemap's footing and the guard's two
   exit codes). **Everything in this record is the founder's, relayed by Cowork, unless a line says
   otherwise; the implementer observed none of it.** The command was
   `bash scripts/deploy_pages.sh --branch main public-dashboard`:
   - **The first real run of the edge guard** (`scripts/edge_guard.sh`, added by #135). Through the
     VPN it read `colo=LHR loc=GB` before the build, and let the run go on. Until this run the guard had
     been exercised only against a stand-in and by one read-only probe of the implementer's. *Evidence
     kind: relayed. It is one accepting reading; no refusal has been observed on a real run.*
   - **The stamp read back clean.** 5 files uploaded and 17 already present. Deployment `f91b1d81`.
   - **`readback_pages.sh`: PASS on both hosts.** `openbed.ng` serves `/assets/index-1pfAOUSl.js`, the
     privacy notice reads "Version 1.2", and no FLAG line printed. *Evidence kind of the bundle name,
     mine: a build of this tree on 2026-10-10 names the same file, which shows the code builds that
     bundle and not what is served.*
   - **`/sitemap.xml` on `openbed.ng`:** 200, `application/xml`, seven `<loc>` entries: `/`, `/about`,
     `/how-it-works` and the four guides. No query string and no data path. *My own check: a build of
     this tree emits those same seven addresses; the response itself is the founder's reading.*
   - **`/hospital-bed-availability-nigeria`:** 200, `text/html`.
   - **The sitemap was submitted once in Search Console** (the founder). **The home page is not yet
     read as indexed:** the Search Console TRIGGER row in the decision record's register stays open
     until it is, and the first observation is recorded there when seen.

   **The `openbed.ng` zone settings that must stay OFF** (R-2026-09-25-119 CU-4;
   R-2026-09-27-139 DO-1 b). Each one changed what the custom domain served, on that
   host only, and each was found by a read-back on the custom domain:
   - **Web Analytics (RUM), zone-wide** (CU-4 a). It injected a beacon `<script>` into
     the HTML for a browser-like request. The page's script checks read it WRONG.
   - **Cloudflare managed robots.txt, zone-wide** (CU-4 b). It prepended its own
     `Allow: /` block to /robots.txt. Read-back 7 reads it WRONG.
   - **Email Address Obfuscation, under Scrape Shield** (DO-1 b). It rewrote the
     addresses on /privacy and injected a script. The privacy notice's script check
     reads it WRONG.

   None of the three is switched back on unread. A change to any of them is a change to
   what the site serves, and the next `readback_pages.sh` run on both hosts is the check.

   **One setting in force, which is the opposite case: AI bot policies, Training: Allow**
   (R-2026-09-30-218 GQ, Addendum 2). **The reason: a Training block refuses Googlebot.**
   Cloudflare blocks mixed-purpose search and training crawlers when Training is Block,
   whatever the Search setting says. On 2026-10-10 Googlebot smartphone's `GET` of
   `openbed.ng/` was blocked by Bot Management rule BOBA-199, "Block AI training crawlers"
   (Ray `a48521824bed7cb6`, 12:02:06 Lagos time), its `GET` of `/sitemap.xml` at 12:49:05
   (Ray `a4856656be871647`), and Search Console reported the home page as "not indexed:
   access forbidden (403)". The founder changed Security > Settings > AI bot policies,
   Training, from Block to Allow, on 2026-10-10. Search and Agent stay Allow. Bot Fight Mode
   stays off, Browser Integrity Check stays on, Under Attack stays off. *Evidence kind:
   relayed. The cause is Cloudflare's Security Events, read read-only by Codex and passed on
   by Cowork; the change is the founder's; I read nothing hosted. No check in
   `scripts/readback_pages.sh` sends a crawler's user agent, so the by-hand crawl check below is its only
   read-back, and Search Console is its real one.*

> **These read-backs are on the `*.pages.dev` deployment URL or alias. They do NOT
> discharge the edge-headers step**, which is on the custom domain and is part of
> what Bundle 2 waits for. The two look alike in a report and are not the same
> evidence.
>
> **The cutover is no longer HELD** — this sentence said it was until 2026-09-21,
> after R-2026-09-20-36 A2 had lifted it. **What changed is only the hold, not the
> evidence:** the 2026-09-21 report was taken entirely on `*.pages.dev`, and the
> EVIDENCE gate on 018 needs sections 4, 5 and 6 on `openbed.ng` (R-2026-09-21-40).
>
> **NOT OBSERVED AT THE EDGE, and named rather than implied:** `X-Robots-Tag` on a
> FAILURE response. Every failure RESPONSE carries the header in code — see the known
> gap below for the path that produces no response at all — and it is asserted in
> `tests/db/beds_json_served.test.ts`, but 500, 502 and 503 cannot be produced on
> production without breaking production.
>
> **The preview-deployment probe is DECLINED — R-2026-09-20-32 B1 — and not on cost.**
> The reason to observe a header on a failure path is that the path leaks something or
> loses a control. Here the control is `noindex` on a document that, when failing,
> **carries no bed data at all**: the body is `{"error": "<a generic reason>"}`. A
> crawler indexing that is close to harmless, so the observation buys very little, and
> it would add a deployment to a history that is itself evidence in the
> what-is-running question.
>
> **The one condition that reopens it, named so this is a decision and not a
> permanent silence:** a preview deployment against a NON-PRODUCTION project with the
> Preview environment variables unset, **taken if the failure path ever comes to carry
> data.** Until then the header on a failure response is a code assertion, and this
> runbook says so rather than implying it was checked.

> **A KNOWN GAP IN THE DEPLOYED ARTIFACT, recorded so nobody reads the claim above
> unqualified (R-2026-09-20-33 B3).** `serveBedsCached` calls the edge cache outside
> any `try`, so **an exception raised inside a cache operation never reaches the
> failure builder** and carries none of its headers — no `X-Robots-Tag`, no
> `no-store`. It is a rare path and it carries no bed data, which is why the fix was
> sequenced after this deployment rather than before it.
>
> **This caveat names no commit on purpose.** It binds **every artifact built before
> the cache fix lands — including the one this report names.** A SHA written here
> before the deploy happened would be a composed identifier, which is the defect the
> fourth clause exists to remove.
>
> The fix ships as its own pull request immediately after this report: one `try`
> around the cache calls only, never around the origin read.
>
> ---
>
> **CLOSED 2026-09-21, and this note is why the caveat above could not close itself.**
> The fix landed in #54 (`9086364`, merged at `4803d20`) and **is in the artifact the
> 2026-09-21 report names**: `serveBedsCached` now wraps each cache call in its own
> `try`, a read that throws is a miss, a write that throws is skipped, and no cache
> exception escapes the module.
>
> **The caveat deliberately named no commit — correct then, and exactly what made its
> expiry invisible.** Binding "every artifact built before the fix lands" cannot go
> stale, and for the same reason it cannot announce that it has been satisfied: a
> reader in 2026-10 would find a live-sounding KNOWN GAP describing code that no
> longer exists. **A caveat with no expiry condition needs a closing note or it
> outlives its subject.** Superseded by note rather than rewritten, per method note 8.

**If any read-back does not return what is expected, that is a scope change to
report, not to work around, and the custom-domain cutover stays held.**

**Why this is required rather than tidy.** Before 2026-09-20 these steps assumed a
deployment had happened by some mechanism that was never named, and this runbook
named the wrong one — it said to push to `main`, which for a direct-upload project
deploys nothing. A report can therefore say "deployed" when nothing was, and every
step below it inherits that. Naming the artifact, the commit and the command is what
makes the report checkable by someone who was not there. It also makes visible the
case where what is running was never reviewed, because the commit will not be an
ancestor of `main`.

**USE THE WRAPPER, and what it does not do.** `bash scripts/deploy_pages.sh --branch
<production branch> <app>` refuses a dirty tree, refuses a `HEAD` that is not an
ancestor of `origin/main`, builds (which stamps the artifact), **reads the stamp back
and refuses to upload unless it names the commit just verified, clean**, uploads, and
then prints all four clauses for this report.

**THE APP ARGUMENT IS REQUIRED and is never defaulted** (R-2026-09-22-57 B). For the
public dashboard the invocation is `bash scripts/deploy_pages.sh --branch main
public-dashboard`. A name the wrapper does not recognise is refused rather than
falling back to another app — a typo that deployed a different site would be the
accident this wrapper exists to remove. The deployable apps are the directories under
`apps/` carrying a `wrangler.toml`, and the Pages project name comes from that file,
so the wrapper and Cloudflare read the same source. **It is local and defeatable** — running wrangler by
hand bypasses it entirely — so it removes the accident, not the deliberate act, and
it still cannot see what Cloudflare serves afterwards. That is what clause 4's
reading is for.

**BEFORE THE DEPLOY COMMAND, CONNECT THE VPN (Proton, UK or NL); the wrapper checks the
edge** (R-2026-09-30-217 GP). Cloudflare's Lagos edge answers API calls from Nigerian
networks with an HTML 429 (the cause as ruled, from the founder's runs of 2026-10-10,
relayed by Cowork), and a deploy that meets it fails after the build and before anything
is uploaded. So before anything is built the wrapper reads Cloudflare's own trace, prints
the `colo` and `loc` it read, and refuses with exit 1 when the colo is LOS or the loc is NG, and stops with exit 2 (the check could not run) when the trace cannot be read or is not a trace.
*Restated 2026-10-10 (R-2026-09-30-218 GQ-5 b). Until then this sentence read "refuses with exit 1 when the colo is LOS, the loc is NG, or the trace cannot be read"; an edge that cannot be read is now a check that could not run, exit 2, and the two are told apart by the status.* If it refuses, connect the VPN, check that the colo it prints
is not LOS, and run the same command again. Optionally `export CLOUDFLARE_ACCOUNT_ID=<the
account id>` in your shell first, never in a file in this repository: it makes wrangler
skip its `GET /accounts` call, which was not the cause and is not fixed by skipping it.
The check is `scripts/edge_guard.sh`, local and defeatable like the wrapper that sources it.
