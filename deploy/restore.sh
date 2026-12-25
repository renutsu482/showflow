#!/usr/bin/env bash
# Replaces the database with a backup:  bash deploy/restore.sh <file.dump.age> <age key file>
# Everything written after that backup is lost.
. "$(dirname "$0")/lib.sh"

[ $# -eq 2 ] || { echo 'Usage: restore.sh <file.dump.age> <age key file>' >&2; exit 1; }
# Decrypt first, so that a wrong key or file leaves the running database alone.
dump="$(mktemp)"
trap 'rm -f "$dump"' EXIT
age -d -i "$2" "$1" >"$dump"

if [ "${CONFIRM:-}" != yes ]; then
  read -r -p 'This replaces the current database. Type "yes": ' answer
  [ "$answer" = yes ] || exit 1
fi

compose stop api worker
compose exec -T postgres dropdb -U showflow --force showflow
compose exec -T postgres createdb -U showflow showflow
compose exec -T postgres pg_restore -U showflow -d showflow --exit-on-error <"$dump"
compose up -d
echo 'Restored.'
