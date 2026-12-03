#!/usr/bin/env bash
# Builds throwaway databases from 00_supabase_stubs.sql and every migration, runs the security suites, and fails if
# any check failed or a suite recorded nothing. CI runs it against a Postgres 17 service; locally, point PGHOST/PGPORT/
# PGUSER at the scratch server (never the live project).
set -euo pipefail
cd "$(dirname "$0")/.."
export PGOPTIONS="-c client_min_messages=warning"

run() { psql -X -q -v ON_ERROR_STOP=1 -d "$1" -f "$2" > /dev/null; }
build() {
  psql -X -q -d postgres -c "drop database if exists $1" -c "create database $1"
  run "$1" supabase/tests/00_supabase_stubs.sql
  for f in supabase/migrations/*.sql; do run "$1" "$f" || { echo "Migration failed: $f"; exit 1; }; done
}

build ci_a
run ci_a supabase/tests/11_attack_tests.sql
run ci_a supabase/tests/21_test_047_security.sql   # after 11 on the same database (see the note at the top of 21)
build ci_b
run ci_b supabase/tests/22_test_048_qa.sql

bad=0
for t in "ci_a attack_results" "ci_a sec047_results" "ci_b qa048_results"; do
  set -- $t
  res=$(psql -X -tA -F ' ' -d "$1" -c "select count(*), count(*) filter (where not pass) from $2" | tr -d '\r')
  total=${res% *}; failed=${res#* }
  echo "$2: $((total - failed)) of $total passed"
  if [ "$total" = 0 ] || [ "$failed" != 0 ]; then bad=1; psql -X -d "$1" -c "select * from $2 where not pass"; fi
done
exit $bad
