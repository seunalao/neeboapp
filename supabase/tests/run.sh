#!/usr/bin/env bash
# Runs each database behaviour test (tests/*_test.sql) against its own throwaway database.
# Needs psql and a Postgres server you can create databases on, e.g.
#   PGHOST=localhost PGPORT=5432 PGUSER=postgres npm run test:db
set -euo pipefail
cd "$(dirname "$0")/.."
for test in tests/*_test.sql; do
  DB="neebo_test_$$"
  psql -q -c "create database $DB" >/dev/null
  # shellcheck disable=SC2046
  if ! psql -q -d "$DB" -v ON_ERROR_STOP=1 \
      -f tests/supabase_stubs.sql \
      $(ls migrations/*.sql | sort | sed 's/^/-f /') \
      -f "$test" > /dev/null 2> >(grep -v -E 'wal_level|HINT' >&2); then
    psql -q -c "drop database if exists $DB" >/dev/null
    echo "FAILED: $test" >&2
    exit 1
  fi
  psql -q -c "drop database if exists $DB" >/dev/null
  echo "passed: $test"
done
