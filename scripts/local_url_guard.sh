#!/usr/bin/env bash
# ============================================================
# scripts/local_url_guard.sh
# ============================================================
# ONE TEST FOR "IS THIS DATABASE LOCAL", FOR THE SCRIPTS THAT MUST NEVER TOUCH HOSTED
# (R-2026-09-30-228 HA). scripts/seed.sh writes invented hospitals; scripts/neuter.sh plants
# deliberate defects and can push them to the database its hooks are given. Each sources this file
# and calls `require_local_url <url> <reason>` before it does anything. It is never run on its own.
#
# scripts/run_migrations.sh does NOT use it, on purpose: being pointed at hosted is what it is for.
#
# The check and the comments below were scripts/seed.sh's own, moved here unchanged except for the
# last refusal, which now carries the caller's reason. The rulings they cite are that script's.
#
# CLASSIFICATION (Clause 5): LIVE. Planted through both callers: tests/compliance/seed_local_only.test.ts
# and tests/compliance/neuter.test.ts.
#
# NOT ASSERTED HERE, deliberately: which server a local address reaches. A tunnel listening on
# 127.0.0.1 reads as local.
# ============================================================
set -euo pipefail

# ANCHORED ON THE HOST, NOT ON A SUBSTRING OF THE WHOLE URL.
#
# This was `*127.0.0.1*|*localhost*|*@db:*`, matched against the entire URL, so
# a URL with credentials whose host is `localhost.attacker.example.com` READ AS
# LOCAL -- the substring is there, in a domain that is not. Same for a host such as
# `my127.0.0.1.example.net`, or either string appearing in the password or the
# database name. The host is extracted first and matched whole.
# SCHEME FIRST, THEN CREDENTIALS. Order matters and the other way round is a
# bug I shipped and caught one turn later: `${URL#*@}` on a URL with NO
# credentials leaves the string untouched, so `postgresql://localhost:5432/db`
# -- an entirely ordinary form -- parsed its host as `postgresql` and was
# REFUSED. It failed closed, so nothing unsafe passed, but a legitimate local
# URL stopped working.
#
# NO REFUSAL PRINTS THE URL (R-2026-09-29-170, ET-1 f). The refusal used to print
# the URL up to its query, credentials included. Nor does any print the host it
# read: credentials are stripped at the FIRST `@`, so a password holding a raw `@`
# leaves a fragment of itself in what this parse calls the host.
#
# A URL, AND NOTHING ELSE (ET-1 b). A bare `localhost`, `db` or `127.0.0.1` passed
# the host check, and psql then read it as a DATABASE NAME and took the host from
# PGHOST. scripts/provision_target.mjs refuses any other scheme the same way.
require_local_url() {
    local URL="$1" reason="$2" REST AUTH HOST
    # The invoking shell may export nocasematch through BASHOPTS (seed.sh, EV-1 d): every match below is exact.
    shopt -u nocasematch
    case "$URL" in
        postgresql://*|postgres://*) ;;
        *)
            echo "REFUSING: DATABASE_URL must begin with postgresql:// or postgres:// -- anything else psql reads as a database name, and takes the host from its environment." >&2
            exit 2
            ;;
    esac
    # NO QUERY AT ALL (ET-1 a). A host or hostaddr parameter overrides the authority
    # this check reads, and the check used to strip the query before reading the host,
    # so a local authority carrying one reached psql whole. Refused before any host is
    # read, as the secret scan refuses any `?` on a URL it would call local.
    case "$URL" in
        *\?*)
            echo "REFUSING: DATABASE_URL carries a query string -- a host or hostaddr parameter there overrides the host this check reads, so no query is accepted." >&2
            exit 2
            ;;
    esac
    REST="${URL#*://}"            # strip scheme
    REST="${REST#*@}"             # strip credentials IF PRESENT (no-op without an @)
    AUTH="${REST%%/*}"            # strip path
    # A HOST LIST IS NEVER LOCAL (R-2026-09-29-169, ES-2). libpq tries each host of a
    # comma list in turn, with the same password, so the port strip below read only
    # the FIRST: a local first host with a port, then a remote one, passed this check.
    # Refused here, before any host is read.
    case "$AUTH" in
        *,*)
            echo "REFUSING: DATABASE_URL names more than one host -- libpq falls through to the next host with the same password, so a local first host proves nothing." >&2
            exit 2
            ;;
    esac
    HOST="${AUTH%%:*}"            # strip port
    case "$HOST" in
        127.0.0.1|localhost|db|0.0.0.0|'[::1]'|::1) ;;
        *)
            echo "REFUSING: DATABASE_URL does not name a local database: $reason" >&2
            exit 2
            ;;
    esac
}
