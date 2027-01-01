# Runbook — the off-site backup: restoring it, and keeping it safe

**Written 2026-12-27 (R-2026-09-30-227 GZ, R-2026-09-30-230 HC). Section 1, steps 1 to 7, was run for
real on 2027-01-01, as the first restore drill, and passed (section 6). Steps 8 to 13 of section 1, and
sections 2 to 4, have never been run.**
The commands of section 1, steps 2 to 7, were run word for word on a local database on 2026-12-27.
*Restated 2027-01-01 (R-2026-09-30-237 HJ): until then this read "No part has been run on hosted."*
Each section says when it has been used for real.

Every night a private repository, `openbed-backups`, copies eight tables, checks the copy, encrypts
it and stores it in a Backblaze bucket in the EU. Its own README says how. This document is for
the days when something is lost.

**IF DATA WAS CHANGED OR DELETED WRONGLY, DOWNLOAD THE LAST GOOD COPY TODAY, before anything else**
(section 1, step 1). A good copy lives about 14 days. The nightly job copies the damage too, marks it
verified, and the good copies then run out one by one.

| What happened | Go to |
|---|---|
| The database is lost or damaged; or it is drill day | Section 1 |
| The USB stick with the private key is lost | Section 2 |
| The paper copy of the private key is lost | Section 3 |
| The Backblaze upload key has leaked | Section 4 |
| The backup role's password may have leaked, or is due to change | Section 5 |
| It is time for the quarterly drill | Section 6 |
| Supabase is moving from Pro to Free | Section 7 |
| Should Supabase go back to Pro? | Section 8 |

**Three facts that everything below rests on:**
- **A copy can be opened only with the private key,** and that key exists in two places: a USB stick
  and a sheet of paper, both offline. If both are lost, every copy is useless.
- **A copy lasts about 14 days.** Backblaze hides a file at 13 days and deletes it a day later. For
  its first 13 days a lock stops anyone deleting it by accident or with the upload key.
- **A copy holds no contact details or sign-in addresses; pseudonymous session ids only.** So a
  restore brings back facilities, agreements, bed counts and the audit log. It does not bring back
  facility contacts, the operator's sign-in or the wards' sign-ins. Those are entered again by hand.

**Never paste into a chat, or into this repository:** the private key, a password, a key id, a
connection address, or a file name from the bucket.

---

## 1. Restore from an encrypted copy

**The drill and the real thing use the same steps.** The drill stops after step 7 and deletes the
new project the same day. **Always restore into a NEW project, never over a database that still answers.**

**If Supabase itself still has a daily backup** (Pro only), look at that first: it holds the
sign-ins and the contacts too. `docs/runbook-supabase-project-creation.md` section 4 says how.

**You need:** the USB stick or the paper copy; the Backblaze sign-in; a deploy checkout of this
repository at `main`; and `age`, `psql` and `pg_restore` on the Mac.

**Step 1: get the copy.** Sign in to Backblaze in a browser and open the backup bucket. Look under
`verified/`, and choose by what happened:
- **The database was lost, or this is a drill: the newest file.**
- **Data was changed or deleted wrongly: the newest file from BEFORE it happened.** `verified/` means
  only that the copy matched the database that night, so a copy made after the damage is verified and
  damaged. If you are not sure when it happened, take an earlier file, and download several.

Use `unverified/` only if `verified/` has nothing usable, and tell Cowork,
because that copy failed its comparison. **Write down the SHA-1 and the size that Backblaze shows,**
then download the file. No key has to be made for this.

Then make a private folder in your home folder, and move the download into it with the name
`copy.age`. Paste this, and keep the same Terminal window for every step that follows:

```bash
umask 077
export RESTORE_DIR="$(mktemp -d "$HOME/openbed-restore.XXXXXX")"
open "$RESTORE_DIR"
```

**Step 2: check that it arrived whole.** The first line must be the SHA-1 from step 1, and the
second must be the size. **Anything else: download it again.**

```bash
shasum -a 1 "${RESTORE_DIR:?do step 1 first}/copy.age" | cut -d ' ' -f 1
stat -f %z "$RESTORE_DIR/copy.age"
```

**Step 3: decrypt it.** Put the stick in. Set `AGE_KEY_FILE` to the private key's path on the stick:
type `export AGE_KEY_FILE=` and drag the file into the window. It prints nothing when it works.
**`no identity matched`** means the key and the copy do not belong together: a new pair was made
since (sections 2 and 3). Use the older key, or a newer copy.

```bash
age -d -i "${AGE_KEY_FILE:?set AGE_KEY_FILE to the private key first}" -o "${RESTORE_DIR:?do step 1 first}/openbed.dump" "$RESTORE_DIR/copy.age"
```

Take the stick out when this step is done.

**Step 4: see what is in it.** It must print eleven lines: eight tables, then three sequences.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
pg_restore --list "${RESTORE_DIR:?do step 1 first}/openbed.dump" | awk '/TABLE DATA/ {print "table", $6 "." $7} /SEQUENCE SET/ {print "sequence", $6 "." $7}' | sort -r
```

```
table app.ward_status_event
table app.ward_status
table app.schema_migrations
table app.facility_reporting_approval
table app.facility_ops
table app.facility_agreement
table app.facility
table app.audit_log
sequence app.ward_status_event_id_seq
sequence app.facility_reporting_approval_id_seq
sequence app.audit_log_id_seq
```

**Step 5: a new project, and its tables.** Make a new Supabase project in **`eu-west-1` (Ireland)**.
**In a paid organisation it is charged for while it exists: read the price Supabase shows before you
confirm.** For a drill call it `openbed-restore-drill`, and delete it the same day. Follow `docs/runbook-supabase-project-creation.md`:
section 1 (the region), section 2 (the exposed schemas) and "Before applying 017" (pg_cron). Then,
from the deploy checkout, apply every migration. **Check that the address is the NEW project's.**

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
bash scripts/run_migrations.sh
unset DATABASE_URL
```

**Step 6: load the copy.** It all goes in as one transaction, so an error leaves nothing behind.
The database's own checks stay on, and they rebuild the public tables as the rows arrive. The first
thing it does is empty the new project's list of applied migrations, because the copy brings its
own. **Any `ERROR`: stop and report. Do not switch any
trigger or check off to get past it.** A second load into the same project fails on purpose.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
( set -o pipefail; { echo 'truncate app.schema_migrations;'; pg_restore --data-only --no-owner --file=- "${RESTORE_DIR:?do step 1 first}/openbed.dump"; } | psql "$DATABASE_URL" -v ON_ERROR_STOP=1 --single-transaction --quiet --output=/dev/null ) && echo LOADED
unset DATABASE_URL
```

It must print `LOADED`.

**Step 7: compare, and bring the migrations up to date.** The first command counts the rows in the
copy; the second counts them in the new project. **The two lists of eight must be the same.** The
third applies any migration that is newer than the copy; often it says there is none. The last
three lines rebuild the area totals and the public snapshot, and count the public facilities. In a new
project the session job can read `STOPPED` until its first run, up to five minutes; if it still reads
`STOPPED` after ten, stop and report.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
echo "--- in the copy"
pg_restore --data-only --file=- "${RESTORE_DIR:?do step 1 first}/openbed.dump" | awk '/^COPY / {t = $2; n = 0; next} /^\\\.$/ {print t, n; t = ""; next} t {n++}' | sort
echo "--- in the new project"
for t in audit_log facility facility_agreement facility_ops facility_reporting_approval schema_migrations ward_status ward_status_event; do psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select 'app.$t ' || count(*) from app.$t"; done
bash scripts/run_migrations.sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select app.refresh_lga_rollup()"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select app.regenerate_snapshot()"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select 'public facilities: ' || count(*) from public.facility_public"
unset DATABASE_URL
```

**Then delete the plain dump. Always, drill or not:**

```bash
rm -f "${RESTORE_DIR:?set RESTORE_DIR to the restore folder first}/openbed.dump"
unset AGE_KEY_FILE
```

**In a real loss, stop there and KEEP the encrypted copy, `copy.age`, until step 13 has passed.** You may
need to load it again, and the one in the bucket may be gone by then. **In a drill, now,** delete the
folder and the encrypted copy in it:

```bash
rm -rf "${RESTORE_DIR:?set RESTORE_DIR to the restore folder first}"
unset RESTORE_DIR
```

**A DRILL ENDS HERE.** Delete the new project in the Supabase dashboard the same day, write the result in the
list at the end of section 6, and press "Ping now" on the drill's check in Healthchecks.

**Steps 8 to 13 are for a real loss only.** Send Cowork the result of step 7 before you start them.

**Step 8: the new project's settings.** Authentication, from `docs/runbook-supabase-project-creation.md`:
section 3 (session limits, sign-ups off), section 9 (Site URL, redirect addresses, link expiry), and
the custom email sender and both templates in `docs/auth-email-templates/`. Section 7 of this
document lists every setting to check. Then section 11 of that document, the keys.

**Step 9: point everything at the new project.** The old project's reference and its publishable key
are written in this repository. This lists every place; run it in the deploy checkout:

```bash
git grep -n "$(node -p "new URL(require('./packages/origins/origins.json').supabaseDirect.production).hostname.split('.')[0]")"
```

Claude Code changes them in one pull request, for Cowork's review: `packages/origins/origins.json`,
`packages/origins/publishable-keys.json`, `supabase-proxy/index.js`, three scripts, the tests, and
`database/migrations/applied-hosted.json`. Lines that
record a past event keep the old reference, and so do the migrations, which are frozen.
Outside the repository, the founder changes: the service key held by Cloudflare Pages; the
publishable key inside UptimeRobot's second monitor (`docs/runbook-sensor.md` section 1); and
`BACKUP_DATABASE_URL` (section 5).

**Step 10: deploy, in this order.** The proxy (`docs/runbook-cloudflare-worker-proxy.md`), the public
dashboard (`docs/runbook-cloudflare-pages-beds-json.md`), the ward console
(`docs/runbook-ward-console-deploy.md`), then the admin app (`docs/runbook-admin-deploy.md`).

**Step 11: the operator's sign-in,** by section 12.3 of `docs/runbook-supabase-project-creation.md`.

**Step 12: each facility's contacts and ward sign-ins,** by section 12.4 of that document, from the
founder's own current list (section 7) and the signed originals. The list has what changed since signing. **Until this is done no ward can report, and every bed count on the page is as old
as the copy.** The page shows each count's age. Telephone each facility and say so.

**Step 13: the backup.** The role exists again but has no password and cannot sign in. Do section 5,
then run the nightly job by hand and see it pass.

**Only now delete the encrypted copy:** the last block of step 7. In a new Terminal window, first type
`export RESTORE_DIR=` and drag the `openbed-restore` folder into it.

## 2. The USB stick is lost

**Treat the private key as known to a stranger.** On its own it opens nothing: they would also need
the Backblaze sign-in. So this is for today, not for this minute.

1. **Find the paper copy. It is now the only way to open the copies you have.** If it is lost too,
   carry on: the copies already made cannot be opened, and every new one can.
2. **Change the Backblaze password** if it was on the stick, or anywhere near it, and check that
   two-step sign-in is on.
3. **Make a new pair, on a new stick.** `-pq=false` matters: age 1.4.0 makes a newer kind of key by
   default, which the nightly job refuses. Set `NEW_KEY_FILE` to a path on the new stick first, as in
   section 1, step 3.

   ```bash
   umask 077
   age-keygen -pq=false -o "${NEW_KEY_FILE:?set NEW_KEY_FILE to a path on the new stick first}"
   age-keygen -y "$NEW_KEY_FILE"
   ```

   The last line is the PUBLIC key. It begins `age1` and has 62 characters.
4. **Write the new private key on paper.** Prove the paper by typing it back: section 3, step 2.
5. **Give the job the new public key.** In `openbed-backups`: Settings, Secrets and variables,
   Actions, Variables, `AGE_PUBLIC_KEY`. It is public, so it is a variable and not a secret.
6. **Run the nightly job by hand and see it pass.** Then do section 1, steps 1 to 4, on that new copy
   with the new key. **Until step 4 prints its eleven lines, the new key is not proved.**
7. **Keep the old paper copy for 15 days,** marked with the date. The older copies need it. After
   that they are gone; destroy it.

The seven nights and the drill calendar do not start again because of a new key.

## 3. The paper copy is lost

**If you know it was destroyed** (a fire, a shredder), the key is still secret. Make a new paper copy
from the stick:

1. Open the private key's file on the stick and copy the line that begins `AGE-SECRET-KEY-1` by hand.
2. **Prove the paper by typing it back.** This block waits for you to type the line from the PAPER,
   not from the screen, and nothing shows as you type:

   ```bash
   read -rs TYPED_KEY && export TYPED_KEY
   ```

   Paste the line above on its own, and type the key at its prompt. Then paste:

   ```bash
   printf '%s\n' "$TYPED_KEY" | age-keygen -y
   unset TYPED_KEY
   ```

   It must print the same public key as `AGE_PUBLIC_KEY` in `openbed-backups`. **Anything else, or
   `malformed secret key`: the typing or the paper is wrong. Correct it and do this again.**

**If you do not know where it is,** someone may have it. Do section 2, steps 2 to 6, and use the old
stick's key in place of the paper for the older copies. Wipe the old key after 15 days.

**Keep the two copies in two different buildings.** One fire must not take both.

## 4. The Backblaze upload key has leaked

**What a stranger can do with it:** add files, and hide ours. **What they cannot do:** read, list or
delete a file. A hidden file is still there, and still locked until 13 days after it was made.

1. **Delete the key,** in Backblaze, Application Keys. That stops it at once. The next nightly copy
   will fail until step 3 is done.
2. **Make a new one with Backblaze's command-line tool. Do NOT use the website's "Write Only" type:** that
   key can also delete files and change the bucket's rules (tried 2026-12-26). It is more dangerous than
   the key that leaked, and the job refuses it. The right key can do exactly two things, `listBuckets` and
   `writeFiles`, in the backup bucket alone.

   **You need** the tool (`brew install b2-tools`) and the account's **master key**, its id and the key
   itself. If the master key was not kept, generate a new one on Backblaze's Application Keys page. That
   page says that doing so cancels the old master key.

   **Sign in.** Paste this line on its own. It asks for the master key's id, then for the key, which does
   not show as you type or paste it. **Never put the key on the command line itself.**

   ```bash
   b2 account authorize
   ```

   **Make the key.** First type `export BACKUP_BUCKET=` followed by the backup bucket's name. **This prints the
   new key once, on the screen, and never again:** first its id, then the secret. Keep the window open
   until step 3 is done.

   ```bash
   b2 key create --bucket "${BACKUP_BUCKET:?set BACKUP_BUCKET to the name of the backup bucket first}" openbed-backup-upload-only listBuckets,writeFiles
   ```
3. **Put it in `openbed-backups`:** the secrets `B2_KEY_ID` and `B2_APPLICATION_KEY`. Both change. Then **sign
   the tool out,** which removes what it stored on the Mac:

   ```bash
   b2 account clear
   unset BACKUP_BUCKET
   ```

   **Then clear the window** with Command-K, and close it. The secret was on the screen.
4. **Run the nightly job by hand and see it pass.**
5. **Look in the bucket,** with hidden files shown. Expect one file a night, plus one for each run by
   hand. **Too many files:** the bucket has a storage limit and a stranger's files count towards it, so
   a full bucket makes the nightly copy fail. Tell Cowork before deleting anything. **A recent copy that
   is hidden:** remove the hide marker, which should bring it back, and do it that day. **We have not tried
   this.** Tell Cowork what you see before and after.
6. **Find out how it leaked.** Anyone who can push to any branch of `openbed-backups` can read all its
   secrets. If that is how, the database password and the Healthchecks address leaked too: do section 5,
   and make a new address for the check.

## 5. Change the backup role's password

**When:** if it may have leaked; before anyone else is given push access to `openbed-backups`; or after
a restore (section 1, step 13).

1. **Run the founder's script again.** It is not in this repository. It sets a new password on the
   role, which replaces the old one, and writes the new address to the `BACKUP_DATABASE_URL` secret.
2. **Read its last lines.** If a step after the first failed, it tries to switch the role's login off
   and says whether it did. The backup then fails until the script is run again.
3. **Run the nightly job by hand and see it pass.**

**Not tested:** how soon the pooler refuses the old password; it may cache one briefly. Open sessions
are not cut.

**To stop the role at once,** without the script. The role can read eight tables and change nothing,
and the nightly copy fails until step 1 is done. It must print `ALTER ROLE`.

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -c "alter role openbed_backup nologin"
unset DATABASE_URL
```

## 6. The quarterly drill

**A backup that has never been restored is a hope.** Every quarter, do section 1, steps 1 to 7, into a
temporary project, and delete the project.

**The reminder is a second check in Healthchecks,** named "OpenBed restore drill": period 92 days,
grace 7 days. **It is pinged only when a drill passes,** by its "Ping now" button, so a drill that is
forgotten and one that fails both send an email. **The next drill is due by 2027-04-03.**
*Restated 2027-01-01 (R-2026-09-30-237 HJ): until then this ended "Not made yet: a founder step." The founder reports
that the check exists, and pinged it on 2027-01-01. Cowork has not seen that page.*

**A drill passes when** step 2's two values match, step 4 prints its eleven lines, step 6 prints
`LOADED`, and step 7's two lists are the same. **A drill that fails:** do not ping. Tell Cowork the
same day. Supabase goes back to Pro until one passes (section 8).

**Use the paper copy once a year,** typed as in section 3, so that both copies of the key are known to
work.

| Date | Copy made on | Key used | Result | Read by |
|---|---|---|---|---|
| 2027-01-01 | 2026-12-31 | USB stick | passed | Cowork |

**The first drill, 2027-01-01** (relayed by Cowork, R-2026-09-30-237 HJ).
- **The copy:** the scheduled run 52896279985, started 2026-12-31 03:46:22 UTC; 14,296 bytes, downloaded from
  `verified/` by the founder. Its SHA-1 was the one Backblaze shows. The paper copy of the key was not used.
- **The project:** new and empty, `eu-west-1`, Postgres 17.12 (hosted is 17.6), with pg_restore 18 on the Mac. 32
  migrations were applied after the bootstrap, from a clean deploy checkout at `83921737`.
- **The result:** step 4 gave its eleven lines and step 6 printed `LOADED`. Step 7's two lists were the same:
  audit_log 116, facility 2, facility_agreement 1, facility_ops 2, facility_reporting_approval 1,
  schema_migrations 33, ward_status 11, ward_status_event 89. Then 0 migrations applied, and 1 public facility. It
  took about 11 minutes, 03:31 to 03:42 UTC, the founder's typing included.
- **Cowork's own reading of both projects, read-only, 03:44 UTC:** all eight tables identical to hosted by a digest
  over every row, not by count alone; the three sequences at the same values; the public ward rows (category, beds,
  time) identical. Hosted had not changed since the copy was made. The practice project held no sign-in, no facility
  contact and no ward account, as designed.
- **The jobs there:** six, all active. `session_job_state` read `STOPPED` at 03:44:54 UTC, before the job's first run.
  The job ran at 03:45:00 and the state read `RUNNING` at 03:45:04.
- **Afterwards:** the practice project was deleted; at 04:17 UTC Cowork read the list of projects, and only the live
  one was there. The script deleted the opened copy, and the founder deleted the downloaded encrypted one.

**How it differed from section 1, on Cowork's word:**
- One script of Cowork's ran the commands of steps 2 to 7 and stopped at the first unexpected result. It is not in
  this repository. Cowork had rehearsed it on local databases, with made-up rows.
- It asked for the connection string first, and refused the live project and any project that was not empty.
- The size was compared with the nightly job's log, not with Backblaze's page.
- The exposed schemas (section 2 of `docs/runbook-supabase-project-creation.md`) were left as Supabase sets them for a
  new project. They were not read.

**Steps 8 to 13 have still never been run.**

## 7. Moving Supabase from Pro to Free

**Not before every box here is ticked, and Cowork has said so.**

- [x] The founder's paperwork register, row 15, is approved
  - Ticked 2027-01-01 (R-2026-09-30-237 HJ): approved, on the founder's word, before the first real backup of 2026-12-27.
- [ ] Seven scheduled nightly copies in a row, each verified. One failure starts again
  - **5 of 7 on 2027-01-01,** each read by Cowork (R-2026-09-30-236 HI, R-2026-09-30-237 HJ):
    1. run 52219321441, 2026-12-28 03:46:34 UTC
    2. run 52444654840, 2026-12-29 03:55:07 UTC
    3. run 52673643830, 2026-12-30 03:46:25 UTC, 33 ledger rows, 14,010 bytes
    4. run 52896279985, 2026-12-31 03:46:22 UTC, 14,296 bytes
    5. run 53084219388, 2027-01-01 03:46:46 UTC, 14,296 bytes
  - Runs started by hand are not counted.
- [x] One copy restored into a temporary project, and the two lists the same (section 1)
  - Ticked 2027-01-01 (R-2026-09-30-237 HJ): the first drill, recorded in section 6. The two lists were the same, and Cowork's
    digest over every row of all eight tables matched hosted.
- [x] A run made to fail on purpose reached the founder by email
  - Ticked 2027-01-01 (R-2026-09-30-236 HI): run 52084503196, 2026-12-27 08:56:09 UTC, reported fail, and Healthchecks emailed the
    founder (R-2026-09-30-228 HA).
- [x] The session limits are proved on hosted (033): a sign-in is given its 24-hour end, and an idle one ends
  - Ticked 2027-01-01 (R-2026-09-30-236 HI): the record is the last box of "033's apply" in
    `docs/runbook-supabase-project-creation.md`. Supabase Pro's own two limits were still on, so **step 4 below
    stands: prove it again after the move to Free, when 033 works alone.**
- [ ] Data transfer is well under 5 GB a month
- [ ] The uptime monitor still reaches the database, so the project never looks idle
- [ ] The privacy notice no longer says that service logs are kept for 7 days. Free keeps 1 day
- [x] The restore drill's check exists in Healthchecks (section 6)
  - Ticked 2027-01-01 (R-2026-09-30-237 HJ), on the founder's report: 92 days with 7 days' grace, pinged on 2027-01-01. Cowork has
    not seen that page.
- [ ] **The founder holds their own current list of every facility's contacts and every ward's sign-in address,
      kept outside Supabase,** and has said where it will be kept up to date from now on. The copy holds
      neither, and Free has no backup of its own, so without this list they would be lost with the database

**Keeping that list:** change it on the day a contact or a ward sign-in changes. When a contact is erased
(section 12.6 of `docs/runbook-supabase-project-creation.md`), erase it from the list too. It holds
personal data: never in this repository, a chat, or `openbed-backups`.

**What Free takes away** (Supabase's documents, read 2026-12-26; read them again on the day):

| Pro gives | On Free | What replaces it |
|---|---|---|
| Two session limits | gone | migration 033 |
| Daily backups | gone | the nightly copy, which holds less |
| 7 days of logs | 1 day | nothing |
| Leaked-password protection | gone | nothing: people sign in with an emailed link |
| Never paused | paused after about a week without use | the uptime monitor's reads |
| More room for the database | **500 MB** | section 8 |
| More data transfer | **5 GB a month** | section 8 |

**1. Write down every setting before.** Send Cowork the list, without any secret: access-token life;
the two session limits; sign-ups off; link expiry; Site URL and every redirect address; each rate
limit; that the custom email sender is on, its host and the address it sends from; and the text of both
email templates.

**Do not switch the custom email sender off, then or later.** On Free the email templates can be changed
only while it is on.

**2. Change the plan,** at a quiet hour, on a day when the last nightly copy was verified.

**3. Read every setting back,** the same hour, against the list. **Supabase's documents do not say what
happens to a rate limit you had changed.** The two session limits will be gone or have no effect; that
is expected.

**4. Prove the session limit again.** Only now is 033 working alone. Use a test sign-in, leave it unused
for more than 8 hours, then open the console: it must say "Signed out".

**5. See the next nightly copy verified,** and `openbed.ng/api/health` read 200.

**Anything wrong in 3, 4 or 5: go back to Pro the same day,** then find out why.

## 8. Going back to Pro

**Go back when any one of these happens:**

- Two nightly copies in a row fail.
- A restore drill fails.
- The session job cannot be kept running (`background_job` in the health check).
- The database is over **350 MB**, or transfer is over **3.5 GB** in a month.
- Supabase sends any warning that the project may be paused.
- A table that the copy leaves out because it is empty starts to hold data.

**How:** change the plan in the Supabase organisation's billing page. Then switch both session limits on
again (`docs/runbook-supabase-project-creation.md`, section 3), and see a daily backup listed the next
day. **Leave the nightly copy running.** It is off-site, and Supabase's backups are not.

**Before it comes to that, prune the history of scheduled jobs,** at whichever of these comes first: that
history reaches **100 MB**; the whole database reaches **200 MB**; or **2027-06-30**. Nothing prunes it today,
so it needs a change by Claude Code.

**To read the size.** It only reads. The first line is the database, and the second is the history of
scheduled jobs, the largest part of it (27 MB of 42 MB on 2026-12-27).

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"; read -rs DATABASE_URL && export DATABASE_URL
```

Paste the line above on its own, and give it its value at its prompt. Then paste:

```bash
export PATH="/opt/homebrew/opt/libpq/bin:$PATH"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select 'database: ' || pg_size_pretty(pg_database_size(current_database()))"
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -tAc "select 'job history: ' || pg_size_pretty(pg_total_relation_size('cron.job_run_details'))"
unset DATABASE_URL
```
