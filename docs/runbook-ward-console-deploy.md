# Runbook — deploying the ward console, and reading it back

**Every ward-console deploy runs all three steps, including the first one (H4).**
Steps 2 and 3 are one script run, not a paste (R-2026-09-23-70, the H4 note: on H4
itself, `read -r DEPLOY_URL` consumed the next pasted line, every probe ran against an
empty host, and a good deploy read as a failed one).
A deploy that has not been read back is a claim about what is live, not a fact.

The ward console is the one app here whose bundle carries a **credential**: the
publishable key, tracked in `packages/origins/publishable-keys.json` since
R-2026-09-22-61. **No test in this repository can tell a live key from a dead one** —
a revoked key is still perfectly well-formed, and every guard over it stays green.
**Step 3 is the only check that can**, which is why it runs on every deploy and not
only on a rotation (R-2026-09-23-64).

---

## 1. Deploy through the wrapper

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

*Added 2026-10-03 (R-2026-10-03-FI FI-3, -185). The deploy wrapper turns wrangler's usage telemetry off for the steps it runs (`WRANGLER_SEND_METRICS=false`). A wrangler run outside the wrapper is not covered; the founder may also run `npx wrangler telemetry disable` once on the deploy machine.*

The last line must print the commit you mean to deploy. Every command below runs from
that directory.

From a clean checkout of `main`:

**BEFORE THE DEPLOY COMMAND, CONNECT THE VPN (Proton, UK or NL); the wrapper checks the edge** (R-2026-09-30-217 GP). Cloudflare's Lagos edge answers API calls from Nigerian networks with an HTML 429 (the cause as ruled, from the founder's runs of 2026-10-10, relayed by Cowork), so before anything is built the wrapper reads Cloudflare's own trace, prints the `colo` and `loc` it read, and refuses with exit 1 when the colo is LOS or the loc is NG, and stops with exit 2 (the check could not run) when the trace cannot be read or is not a trace. *Restated 2026-10-10 (R-2026-09-30-218 GQ-5 b). Until then this sentence read "refuses with exit 1 when the colo is LOS, the loc is NG, or the trace cannot be read"; an edge that cannot be read is now a check that could not run, exit 2, and the two are told apart by the status.* If it refuses, connect the VPN, check that the colo it prints is not LOS, and run the same command again. Optionally `export CLOUDFLARE_ACCOUNT_ID=<the account id>` in your shell first, never in a file in this repository: it makes wrangler skip its `GET /accounts` call, which was not the cause and is not fixed by skipping it.

```bash
bash scripts/deploy_pages.sh --branch main ward-console
```

The wrapper refuses a dirty tree, a commit that is not on `origin/main`, and a build
whose stamp does not name the commit it verified. **Copy the deployment URL wrangler
prints** (`https://<hash>.openbed-ward-console.pages.dev`); steps 2 and 3 take it as
their argument. Once `app.openbed.ng` exists, either URL works — they serve the same
deployment.

## 2. Run the read-back — it reads `/version.json` and runs step 3's probe

From the same deploy checkout, with the deployment URL from step 1 in place of
`HASH`:

```bash
bash scripts/readback_ward_console.sh https://HASH.openbed-ward-console.pages.dev
```

**Step 2** is its first two checks: the deployed `/version.json` must name **this
checkout's HEAD** (the commit the wrapper printed) with `"dirty": false`. Run it before
refreshing the checkout.

**Since the design pass's D2 (R-2026-09-26-132),** the same run also reads:
- `/favicon.ico` on the deployment URL and on `app.openbed.ng`, which must equal this
  checkout's `apps/ward-console/public/favicon.ico` byte for byte and must not be
  `text/html` (the SPA fallback);
- the stylesheet the page links, and one woff2 font it names, which must be served as
  exactly `font/woff2`.

**The browser check after D2's first deploy, on a phone** (the kickoff's D2 definition of
done). Open `app.openbed.ng` on a phone in a private window. **PASS:** the page is laid
out at the phone's width, with no sideways scroll; the header shows the mark and
"OpenBed"; the text is in the design's typefaces, loaded from `app.openbed.ng` (a
desktop browser's Network tab, at a phone-sized window, shows the woff2 files); and the
console, read on a desktop browser, shows no Content-Security-Policy violation. A
violation, or a font loaded from any other host, is a STOP. The founder approves the
look there. That approval is one of the three that close box 14 of 12.4 step 1 in
`docs/runbook-supabase-project-creation.md`.

## 3. The live-key probe — BOTH halves, run by the same script

Step 3 reads the key **out of the deployed bundle**, never out of the repository:
the property is that the key the deployment actually ships is accepted, and a key read
from a checkout would prove something about the checkout. It then makes the same
request twice: once with that key, once with a key that is deliberately wrong. **The
wrong-key half is not optional.** Without it, a probe that could never fail would read
exactly like one that passed.

The script prints one line per check, each `ok` or `WRONG` with the value it must
have, and ends with exactly one verdict, **`PASS:` (exit 0)** or **`STOP:` (exit 1)**.
Paste the whole output back. `ERROR:` with exit 2 means a check could not run (no
network, or not run from a checkout), which is neither a pass nor a failure of the
deploy. **Run with no URL, or a non-https one, it STOPs before sending anything** — the
failing half of H4's false STOP.

**Pass — every line `ok`, exactly these values:**

| Line | Must read |
|---|---|
| `step 2 commit` / `step 2 dirty` | **this checkout's HEAD** / **`false`** |
| `step 3 bundles the page loads` | **`1`** |
| `step 3 publishable keys in the deployed bundle` | **`1`** |
| `step 3 scripts` / `app.openbed.ng scripts` | **every script is this host's own**. One `script:` line per `<script>` is printed above it. Any inline script, or one from another host (such as `static.cloudflareinsights.com`), is **WRONG** (R-2026-09-25-119 CU-5) |
| `app.openbed.ng content-security-policy` / `referrer-policy` / `x-content-type-options` / `bundles the page loads` | the same values as step 3's, read on the custom domain, where zone settings apply |
| `step 3 content-security-policy` / `referrer-policy` / `x-content-type-options` | exactly what **this checkout's** `apps/ward-console/public/_headers` sets on `/*`, as rendered by `scripts/render_headers.mjs` (section 4) |
| `step 3 live half status` / `body` | **`200`** / begins **`{"external":`** |
| `step 3 dead half status` / `body` | **`401`** / contains **`"message":"Invalid API key"`** |
| last line | **`PASS: …`** |

**Why `/auth/v1/settings` and not `/rest/v1/`, and it is the reason this probe can
fail at all.** Observed 2026-09-23 (R-2026-09-23-64 C): at the PostgREST root, the
tracked key returns **401 `"Secret API key required"`** and a wrong key returns
**401 `"Invalid API key"`**. **Both are 401.** A status-only probe there would certify a
dead key as live. `/auth/v1/settings` answers **200** for a live key and **401** for a
dead one, and its bodies differ too. It is a **settings read, not a sign-in**: it
sends no email and does not exercise the per-IP auth limits that
R-2026-09-19-23 D4 forbids touching.

**What each failure means:**

- **`step 3 bundles the page loads` or `publishable keys in the deployed bundle`
  reading `0`** — the page or its asset did not load (wrong URL, or a deployment that
  is not the ward console). Not a key problem.
- **`… keys in the deployed bundle` reading `2`** — the bundle carries two different
  publishable keys. Stop; the tracked file and the build disagree.
- **live half `401` with `"Invalid API key"`** — **the deployed key is dead.** It was
  rotated and the tracked line was not updated, or the deployment predates the
  update. See the rotation step in `docs/runbook-key-rotation.md`.
- **dead half anything but `401` + `Invalid API key`** — the probe's own control
  failed, so the live half proves nothing either. Report the output.

**This read-back is the one the rotation step points at**; there is no second copy
of the probe to drift from this one.

## 4. The page's security headers — and why a green read-back is not enough

The console ships a tracked `apps/ward-console/public/_headers` (PR 3.4b-app B; R-2026-09-24-88
BP-10), which Vite copies into the build: a Content-Security-Policy, `Referrer-Policy:
no-referrer` (the sign-in lands with tokens in the URL fragment) and `X-Content-Type-Options:
nosniff`. Step 3's three header lines compare what the deployment serves on `/` against
**this checkout's** file, read by the script, never retyped. So a deploy that dropped or
changed a header reads `WRONG`.

**The CSP's API origins are not in the file** (R-2026-09-24-94 BV-2). Its `connect-src` names
`@API_ORIGINS@`, and `npm run build` fills that from `packages/origins/origins.json` with
`scripts/render_headers.mjs --target production`: **the production API origin AND, since
R-2026-10-02-FF FF-4 g (-182), the production direct Supabase origin**, which the console falls back
to when the Worker is down (D5). `npm run build:local` names the local API origin only: locally the
two are the same address, and the renderer drops the second with its leading space. *Restated
2026-10-02. Until then this read* "the production API origin only". **The read-back's three header
lines follow the renderer, so after this deploy they expect `connect-src 'self'` plus both origins
on production**, and a deploy of the old file now reads `WRONG` on the CSP line.
`npm run build:local` fills the local one only, for a local server (R-2026-09-25-117 CS-2).
The read-back renders the tracked file for production before comparing. *Restated
2026-09-25.* Until then this read "fills that from `packages/origins/origins.json` (`api`,
production and local: the pair `apiOrigin()` chooses between)", and every build named both. So a build that
skipped the render step ships `@API_ORIGINS@` literally, which a browser ignores, leaving
`'self'` only and the sign-in broken; step 3 reads that as `WRONG`. Build with `npm run
build`, never a bare `vite build`.

**A CSP that is too tight breaks the page SILENTLY** (R-2026-09-24-93 BU-2 e). The browser
blocks a stylesheet, a script or a fetch and says so only in its own developer console.
The page may render half-working, every curl-level check above still reads `ok`, and
`tests/compliance/security_headers.test.ts` still passes, because it checks the file, not
the browser. So:

- **Before any change to `_headers` is reported,** the app is built and served locally
  under its headers: `npm run build:local -w apps/ward-console`, then
  `npx wrangler pages dev apps/ward-console/dist`. A plain `npm run build` names only the
  production API, so its sign-in would be refused against the local stack. That is a local
  server: it deploys nothing and needs no Cloudflare login. The app is then loaded in a
  real browser, the console is checked for a CSP violation, and the sign-in is walked end
  to end against the local stack: request a link, open it from the local mail catcher, and
  see the handover load.
- **That local walk is not evidence of production.** The production reading is this
  read-back, on the deploy, plus one load of the deployed page in a browser with its
  console open. A `WRONG` on any header line, or a CSP violation in that console, is a
  STOP.

## 5. Redeploy after the CSP change (R-2026-09-25-117 CS-2 f)

**Until this step reads PASS, the deployed ward console's CSP still names
`http://127.0.0.1:54321`**, because it was built before the renderer took a target. So
before the redeploy, step 3's `content-security-policy` line reads **WRONG** against this
checkout's production rendering. **That WRONG is the expected failing half**: it shows
the read-back tells the old header from the new one.

1. Refresh the deploy checkout to the merged `main` and deploy, exactly as section 1
   says. `npm run build` now renders `--target production`.
2. Run the read-back, exactly as section 2 says.
3. **PASS:** every line is `ok`, and `step 3 content-security-policy` reads
   `connect-src 'self' https://api.openbed.ng` with no local origin.
4. **The browser check** (R-2026-09-25-118 CT-2, which waives R-2026-09-24-93 BU-2 e's
   local walk for this change only; BU-2 e stands for any later `_headers` change).
   - Open a fresh private window, with the developer console open before the page
     loads.
   - Open `app.openbed.ng`, and request a sign-in link for an address on the reserved
     `example.invalid` domain. Sign-ups are off, so no user is made and no email is
     sent, but the request still goes to `api.openbed.ng`.
   - **PASS:** the page shows "If this address belongs to a ward, a sign-in link is on
     its way to it. Open it on this handset. …", and there is no red line in the
     console. The page shows the same sentence whatever the API answered, by design, so
     that a refusal cannot reveal whether an address exists
     (`apps/ward-console/src/main.ts`, `SIGNIN_ANSWERED`).
   - **A CSP block shows "The request could not be sent. Check this handset is online,
     then try again."** That, or a Content-Security-Policy violation in the console, is
     a STOP. Roll the `openbed-ward-console` Pages project back to its previous
     deployment in the dashboard, then read back again.
5. **The hosted auth hooks are off** (R-2026-09-26-131 DG-3). Added 2026-09-26, and
   first due at D2's hosted deploy.
   - In the Supabase dashboard for project `klrlpxysjsjpdkeqdhvl`, open
     Authentication → Hooks.
   - **PASS:** no hook is enabled: neither the custom access token hook nor any other.
     Roles are table lookups enforced in the database (R-2026-09-21-41 A), and a hook
     that minted claims would be a second source of who may do what.
   - Record the founder's word with this deploy's run, below. The local
     `supabase/config.toml` is guarded by `tests/compliance/auth_hooks_off.test.ts`; the
     hosted setting is not readable from this repository, so this step is its only
     check. The register row "The hosted project's auth hooks are off" leaves the
     decision record in the pull request that records this read.
   - **An enabled hook is a STOP.** Report it before anything else is done.

**Run on 2026-09-25, from the deploy checkout at `dd59c7f`** (R-2026-09-25-119 CU-2;
the founder's terminal and browser, read back by Cowork):
- **Deployed** `https://20de9ab4.openbed-ward-console.pages.dev`.
- **Read-back PASS.** Commit `dd59c7f`, dirty false. The CSP read `connect-src 'self'
  https://api.openbed.ng`, with no-referrer, nosniff, one bundle
  (`assets/index-BOfXUqtX.js`) and one key. Live 200, dead 401.
- **Cowork, with a browser User-Agent:** `app.openbed.ng` serves `/version.json` commit
  `dd59c7f`, with the same CSP.
- **Browser check on `app.openbed.ng`:** the page showed the uniform sentence, which
  ends by naming the ward-facing support address, and the console had no red line.
  **PASS.**

**Run on 2026-09-27, from the deploy checkout at `3623d2b`** (R-2026-09-27-139 DO-1 d;
the founder's terminal, phone and browser, read back by Cowork). The first deploy of D2
(the design pass) and P (the privacy link) together:
- **Deployed** `https://f6429a29.openbed-ward-console.pages.dev` from `3623d2b`.
- **`readback_ward_console.sh`: PASS.** The stamp; the CSP and the scripts on both
  hosts; the favicon on both hosts; a self-hosted font; the live key 200 and the wrong
  key 401.
- **The phone check** (section 2), the founder's word: on a phone at `app.openbed.ng`,
  "fits well, everything works". The look is approved, and the privacy link is present
  and opens the notice. This is the ward console's part of box 14 of 12.4 step 1 in
  `docs/runbook-supabase-project-creation.md`, done.
- **Desktop, with DevTools open:** no CSP message in the console, and the woff2 fonts
  load from `app.openbed.ng` itself.
- **Section 5 step 5, Authentication → Hooks:** no hook enabled. **PASS.** The register
  row "The hosted project's auth hooks are off" leaves the decision record in the pull
  request that records this read (R-2026-09-27-139 DO-1 e).

This, together with the admin runbook's section 5, is the closing condition of the
facility-one checklist's CSP box (the Supabase runbook, 12.4 step 1).

**THE PAGE CHECKS SEE WHAT A BROWSER SEES, ON THE CUSTOM DOMAIN TOO (R-2026-09-25-119
CU-5).** Since 2026-09-26 every page fetch presents as a browser (a browser User-Agent,
and `Accept: text/html`). Every `<script>` the page carries is listed, and any script
that is inline or from another host reads WRONG. The same checks then run on the custom
domain. **Why (CU-4):** on 2026-09-25 two Cloudflare zone settings for `openbed.ng`
were changing what we served, and no read-back saw either:
- Web Analytics injected a beacon `<script>` into the HTML **only for a browser-like
  request**;
- a managed `robots.txt` was prepended **only on the custom domain**.

A plain curl against the deployment URL saw a clean page. *Restated 2026-09-26:* until
then the page was fetched once, as plain curl, on the deployment URL, and only its
bundle was counted.

*Added 2026-09-27 (R-2026-09-27-139 DO-1 b):* a third zone setting did the same on
2026-09-27. Email Address Obfuscation (Scrape Shield) rewrote the addresses on the
dashboard's /privacy and injected a script there, on `openbed.ng` only, and
`scripts/readback_pages.sh` read it WRONG. It is off, and all three zone settings that
must stay off are listed in `docs/runbook-cloudflare-pages-beds-json.md`. This
console's host is in the same zone, so the same three apply to `app.openbed.ng`.
