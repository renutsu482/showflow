#!/usr/bin/env bash
# Deploys the newest main: backup, build, then a short stop while the database is migrated.
. "$(dirname "$0")/lib.sh"

git pull --ff-only
compose build
bash deploy/backup.sh
compose stop api worker
compose up -d --wait
git log --oneline -1
