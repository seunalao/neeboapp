#!/usr/bin/env bash
# Runs each database behaviour test (tests/*_test.sql) against its own throwaway database.
# Needs psql and a Postgres server you can create databases on, e.g.
#   PGHOST=localhost PGPORT=5432 PGUSER=postgres npm run test:db
set -euo pipefail
cd "$(dirname "$0")/.."
for test in tests/*_test.sql; do
  DB="neebo_test_$$"
  psql -q -c "create database $DB" >/dev/null
  # Each migration runs in its own transaction, as `supabase db push` does, so mistakes like using a
  # new enum value in the same file that adds it fail here too.
  run() { psql -q -d "$DB" -v ON_ERROR_STOP=1 "$@" > /dev/null 2> >(grep -v -E 'wal_level|HINT' >&2); }
  ok=1
  run -f tests/supabase_stubs.sql || ok=0
  for m in $(ls migrations/*.sql | sort); do
    [ $ok = 1 ] && { run --single-transaction -f "$m" || { echo "migration failed: $m" >&2; ok=0; }; }
  done
  [ $ok = 1 ] && { run -f "$test" || ok=0; }
  if [ $ok = 0 ]; then
    psql -q -c "drop database if exists $DB" >/dev/null
    echo "FAILED: $test" >&2
    exit 1
  fi
  psql -q -c "drop database if exists $DB" >/dev/null
  echo "passed: $test"
done
