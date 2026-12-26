#!/usr/bin/env bash
# ============================================================
# scripts/readback_public_output.sh
# ============================================================
# A HOSTED APPLY MUST CHANGE NO PUBLIC OUTPUT, AND THIS IS THE READING THAT SHOWS IT
# (R-2026-09-24-73 BA-2, first for 020's apply). It is run twice around the apply,
# from runbook step 5 in docs/runbook-supabase-project-creation.md:
#
#   before: bash scripts/readback_public_output.sh https://openbed.ng
#           prints what the public sees and one FINGERPRINT line. No verdict.
#   after:  bash scripts/readback_public_output.sh https://openbed.ng '<fingerprint>'
#           reads it all again: PASS if every part is as it was, otherwise STOP
#           naming each part that moved with no reason to.
#
# WARDS PUBLISH WHILE AN APPLY RUNS, AND THIS READING ALLOWS FOR IT (R-2026-09-30-221
# GT, D). Until 2026-12-26 this header said the comparison was valid only while no ward
# could publish (R-2026-09-24-74 BB-3), and R-2026-09-30-215 GN gated the next hosted
# migration on a reading that is. This is that reading:
#   - the before-reading also records the newest app.ward_status_event id;
#   - a ward with a newer event is NAMED and left out of the comparison;
#   - every other ward row must be identical, in public.ward_public and in beds.json. A
#     ward that changed with no newer event is a STOP;
#   - facility rows must always be identical, in public.facility_public and beds.json;
#   - public.lga_rollup sums wards, so if any ward moved it is reported, not compared.
# A ward that had a row and has none is a STOP even with a newer event: a report changes
# a row and never removes one. (Stricter than GT asked.)
#
# WHAT IS READ. The database is read in ONE statement, so its parts are one moment. Every
# column of facility_public and ward_public is named, updated_at INCLUDED, because a
# fired projection trigger shows as exactly an updated_at that moved (-71 B1). They are
# named, not `select *`, so that a migration ADDING a column does not change every row's
# digest; tests/db/readback_public_output_sql.test.ts reds when a table gains a column
# this does not name. lga_rollup leaves out updated_at, which the five-minute refresh
# rewrites whether or not anything changed. From beds.json: facilities, facility_extras
# (the public address, 031) and wards. The rest of its envelope moves on every
# generation.
#
# WAIT IS NOT A VERDICT. beds.json follows a ward's report by up to a minute or two, and
# the area totals by up to five. A reading taken inside that gap would be wrong in
# either direction, so it says WAIT and exits 2: run the same command again.
#
# WHAT IT CANNOT TELL APART. An event id is taken before its transaction commits, so a
# report that was mid-commit during the before-reading can carry a LOWER id than the one
# recorded. Its ward then reads as changed with no newer event: a false STOP, never a
# false PASS. An operator's edit in the admin is not a ward report, so it reads as a STOP
# too, and is meant to: make none from ten minutes before the before-reading until the
# after-reading has passed.
#
# EMPTY IS NOT EVIDENCE. If every count is 0 before and after, the apply created no
# public row, and nothing more can be said: there was nothing for it to change. The
# verdict then says VACUOUS FOR B1, and B1's evidence remains
# tests/db/migration_020_round_trip.test.ts.
#
# The contract every read-back keeps (the refused URL, one verdict, and a check that
# could not run giving ERROR rather than a verdict) is in scripts/readback_common.sh.
# DATABASE_URL is read from the environment, as scripts/run_migrations.sh reads it,
# so the fence that runs this sets it with `read -rs` and unsets it afterwards.
#
# NOT ASSERTED HERE, deliberately: that nothing ELSE public changed, such as grants or
# the functions anon can execute. This compares output, not privileges.
#
# Usage: bash scripts/readback_public_output.sh SITE-ORIGIN [FINGERPRINT]
# Exit: 0 recorded, or PASS; 1 STOP; 2 nothing was read, or a reading could not run.
# ============================================================
set -euo pipefail

SITE="${1:-}"
EXPECTED="${2:-}"
# shellcheck source=readback_common.sh
source "$(dirname "$0")/readback_common.sh"

rb_require_url readback_public_output.sh 'https://openbed.ng' "$SITE"
SITE="${SITE%/}"

if [ -z "${DATABASE_URL:-}" ]; then
    echo "STOP: DATABASE_URL is not set, so nothing was read."
    echo "  Run this from the runbook fence that sets it with read -rs."
    exit 2
fi

READING="$(dirname "$0")/public_output_reading.mjs"

if [ -n "$EXPECTED" ]; then
    st=0
    node "$READING" check "$EXPECTED" || st=$?
    case "$st" in
        0) ;;
        20)
            echo "STOP: '$EXPECTED' is not a fingerprint this script printed, so nothing was read. Copy the value after 'FINGERPRINT ' from the before-reading, inside single quotes."
            exit 2 ;;
        *)
            echo "ERROR: node exited $st checking the fingerprint -- the reading did not run, so it has no verdict"
            exit 2 ;;
    esac
fi

# `n` is null for a facility that is not public, so its name never leaves the database.
Q_PUBLIC_OUTPUT="select json_build_object('now', floor(extract(epoch from now()) * 1000)::bigint, 'event', (select coalesce(max(id), 0) from app.ward_status_event), 'event_at', (select floor(extract(epoch from max(created_at)) * 1000)::bigint from app.ward_status_event), 'quiet_event_at', (select floor(extract(epoch from max(e.created_at)) * 1000)::bigint from app.ward_status_event e where not exists (select 1 from public.facility_public p where p.facility_id = e.facility_id)), 'applied_at', (select floor(extract(epoch from max(applied_at)) * 1000)::bigint from app.schema_migrations), 'facility_public', (select count(*) || ':' || left(md5(coalesce(string_agg(t::text, E'\n' order by t::text), '')), 12) from (select facility_id, name, lga, state, lat, lng, public_phone_e164, address, updated_at from public.facility_public) t), 'lga_rollup', (select count(*) || ':' || left(md5(coalesce(string_agg(t::text, E'\n' order by t::text), '')), 12) from (select state, lga, category, facility_count, total_beds from public.lga_rollup) t), 'wards', (select coalesce(json_agg(json_build_object('f', t.facility_id, 'c', t.category, 'n', p.name, 'd', left(md5(t::text), 8))), '[]') from (select facility_id, category, offering, bed_count, accepting_effective, gated_by, state, source, monitoring_state, updated_at from public.ward_public) t left join public.facility_public p on p.facility_id = t.facility_id), 'events', (select coalesce(json_agg(json_build_object('f', e.facility_id, 'c', e.category, 'n', p.name, 'id', e.id)), '[]') from (select facility_id, category, max(id) as id from app.ward_status_event group by facility_id, category) e left join public.facility_public p on p.facility_id = e.facility_id))"

read_db() {
    local st=0
    psql "$DATABASE_URL" -X -q -A -t -v ON_ERROR_STOP=1 -c "$Q_PUBLIC_OUTPUT" > "$RB_TMP/db.json" || st=$?
    if [ "$st" -ne 0 ]; then
        echo "ERROR: psql exited $st reading the public tables -- 127 means psql is not on PATH (step P). The reading did not run, so it has no verdict"
        exit 2
    fi
}

# THE ORDER MATTERS. Before: the database, then beds.json, so a report landing between the
# two is newer than the recorded event. After: beds.json, then the database, so a report
# that beds.json shows is always one the database can name.
echo "=== the public output at $SITE, and the public tables behind it ==="
st=0
if [ -z "$EXPECTED" ]; then
    read_db
    site_probe GET /beds.json
    node "$READING" before "$RB_TMP/db.json" "$RB_TMP/body" "$RB_CODE" > "$RB_TMP/reading" || st=$?
else
    site_probe GET /beds.json
    read_db
    node "$READING" after "$RB_TMP/db.json" "$RB_TMP/body" "$RB_CODE" "$EXPECTED" > "$RB_TMP/reading" || st=$?
fi
NOW=""
BAD=""
while IFS= read -r line; do
    case "$line" in
        "FINGERPRINT "*) NOW="${line#FINGERPRINT }" ;;
        "BAD "*) BAD="${line#BAD }"; continue ;;
    esac
    printf '%s\n' "$line"
done < "$RB_TMP/reading"

case "$st" in
    0|20|21|22|24) ;;
    23) exit 2 ;;
    *)
        echo "ERROR: node exited $st reading the public output -- the reading did not run, so it has no verdict"
        exit 2 ;;
esac

if [ "$st" = 24 ]; then
    echo
    echo "STOP: $SITE/beds.json did not answer a snapshot (read '$BAD'), so this reading is no baseline. Do not apply."
    exit 1
fi
if [ -z "$EXPECTED" ]; then
    echo
    echo "RECORDED: the reading before the apply. Keep the FINGERPRINT line. After the apply, run:"
    echo "  bash scripts/readback_public_output.sh $SITE '$NOW'"
    exit 0
fi

echo
case "$st" in
    20)
        RB_OK=0
        echo "The public output changed across the apply. Run nothing further; paste this whole output back." ;;
    21)
        echo "NOTE: every count, before and after, is 0."
        echo
        echo "PASS (VACUOUS FOR B1): the apply created no public row. With nothing public before it, this cannot show that it changed none."
        exit 0 ;;
    22)
        echo "PASS (NO WARD COMPARED): the facility rows read exactly as they did before the apply. Every ward reported in between, so this shows nothing about the ward rows."
        exit 0 ;;
esac
rb_verdict "every row compared reads exactly as it did before the apply. A ward left out is named MOVED above."
