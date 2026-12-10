#!/usr/bin/env bash
# Runs the database behaviour tests against a throwaway Postgres database.
# Needs psql and a Postgres server you can create databases on, e.g.
#   PGHOST=localhost PGPORT=5432 PGUSER=postgres npm run test:db
set -euo pipefail
cd "$(dirname "$0")/.."
DB="neebo_test_$$"
psql -q -c "create database $DB" >/dev/null
trap 'psql -q -c "drop database if exists $DB" >/dev/null' EXIT
# shellcheck disable=SC2046
psql -q -d "$DB" -v ON_ERROR_STOP=1 \
  -f tests/supabase_stubs.sql \
  $(ls migrations/*.sql | sort | sed 's/^/-f /') \
  -f tests/rls_test.sql 2> >(grep -v -E 'wal_level|HINT' >&2)
