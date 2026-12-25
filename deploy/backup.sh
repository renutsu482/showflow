#!/usr/bin/env bash
# Encrypted database dump, kept locally and copied off the server. Run nightly.
. "$(dirname "$0")/lib.sh"

recipient="$(setting BACKUP_AGE_RECIPIENT)"
remote="$(setting BACKUP_REMOTE)"
keep="$(setting BACKUP_KEEP_DAYS)"
keep="${keep:-14}"
[ -n "$recipient" ] || { echo 'BACKUP_AGE_RECIPIENT is not set' >&2; exit 1; }

umask 077
mkdir -p "$BACKUP_DIR"
file="$BACKUP_DIR/showflow-$(date -u +%Y%m%dT%H%M%SZ).dump.age"
compose exec -T postgres pg_dump -U showflow -d showflow -Fc | age -r "$recipient" >"$file.part"
mv "$file.part" "$file"

# Erased customer data must not live on in old backups: the same age limit on both sides.
find "$BACKUP_DIR" -name 'showflow-*.dump.age*' -mtime "+$keep" -delete
if [ -n "$remote" ]; then
  rclone copy "$file" "$remote"
  rclone delete --min-age "${keep}d" "$remote"
else
  echo 'WARNING: BACKUP_REMOTE is not set, the backup exists only on this server' >&2
fi
echo "Backup written: $file"
