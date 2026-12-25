#!/usr/bin/env bash
# Looks for trouble and tells the outside monitor. Run every 5 minutes.
. "$(dirname "$0")/lib.sh"

problems=()
curl -fsS --max-time 10 "https://$(setting DOMAIN)/api/ready" >/dev/null 2>&1 ||
  problems+=('API or database does not answer')
for service in postgres api worker web; do
  compose ps --status running --services 2>/dev/null | grep -qx "$service" ||
    problems+=("$service is not running")
done
failed="$(compose exec -T postgres psql -U showflow -d showflow -tAc \
  "select count(*) from pgboss.job where state = 'failed' and completed_on > now() - interval '1 hour'" 2>/dev/null || echo '?')"
[ "$failed" = 0 ] || problems+=("failed background jobs in the last hour: $failed")
[ -n "$(find "$BACKUP_DIR" -name 'showflow-*.dump.age' -mmin -1560 2>/dev/null)" ] ||
  problems+=('no backup in the last 26 hours')

url="$(setting MONITOR_PING_URL)"
if [ ${#problems[@]} -eq 0 ]; then
  [ -z "$url" ] || curl -fsS --max-time 10 "$url" >/dev/null
  exit 0
fi
printf '%s\n' "${problems[@]}" >&2
[ -z "$url" ] || curl -fsS --max-time 10 --data-raw "$(printf '%s\n' "${problems[@]}")" "$url/fail" >/dev/null
exit 1
