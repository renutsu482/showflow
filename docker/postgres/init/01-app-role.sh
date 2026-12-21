#!/bin/sh
# Runs once, when the Postgres data volume is created.
# Creates the runtime role of the API. It is not the table owner, not a
# superuser and has no BYPASSRLS, so row level security applies to it.
# Table grants are added by the migrations.
set -eu

psql -v ON_ERROR_STOP=1 -v app_password="$APP_DB_PASSWORD" \
  --username "$POSTGRES_USER" --dbname "$POSTGRES_DB" <<'SQL'
CREATE ROLE showflow_app LOGIN PASSWORD :'app_password' NOSUPERUSER NOBYPASSRLS;
SQL
