# Shared by the scripts in this folder: moves to the repository root and loads deploy/.env.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
ENV_FILE="${ENV_FILE:-deploy/.env}"

# Read as data, not run as a script: values like MAIL_FROM contain "<".
setting() { sed -n "s/^$1=//p" "$ENV_FILE" | tail -n 1; }

compose() { docker compose -f deploy/compose.yml --env-file "$ENV_FILE" "$@"; }

BACKUP_DIR="$(setting BACKUP_DIR)"
BACKUP_DIR="${BACKUP_DIR:-/var/backups/showflow}"
