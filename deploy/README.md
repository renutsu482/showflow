# Production setup

One server in Germany: Postgres, API, worker and Caddy (HTTPS, web app) with Docker Compose.
Web app, API (`/api`) and widget (`/api/widget.js`) share one domain.

## Before the first customer (not software)

- Impressum and Datenschutzerklärung of the service.
- A data processing agreement (AVV) with the customer, and with the server, mail and SMS
  providers.
- A lawyer's check of the legal basis for comparing buyers' contact data with requests.

## First installation

1. Server: a VM in a German data centre (e.g. Hetzner, Ubuntu LTS, 4 GB RAM). Allow only
   ports 22, 80 and 443 in the provider's firewall, log in with SSH keys only, and turn on
   unattended security updates.
2. DNS: an `A` (and `AAAA`) record for the app's domain pointing to the server.
3. Install Docker (with the compose plugin), `git`, `age` and `rclone`.
4. `git clone` the repository to `/opt/showflow`.
5. `cp deploy/env.example deploy/.env && chmod 600 deploy/.env`, then fill it in.
6. Mail: verify the sender domain with the provider and set its SPF, DKIM and DMARC records.
7. Backups: run `age-keygen` on **your own computer**, put only the public key into
   `BACKUP_AGE_RECIPIENT`, keep the private key in a password manager. Set up the off-server
   target with `rclone config`.
8. Start: `docker compose -f deploy/compose.yml --env-file deploy/.env up -d --build --wait`
9. Cron (`crontab -e`):

```cron
15 2 * * *  cd /opt/showflow && bash deploy/backup.sh
30 2 * * *  cd /opt/showflow && docker compose -f deploy/compose.yml --env-file deploy/.env run --rm migrate node dist/cli/audit-purge.js
*/5 * * * * cd /opt/showflow && bash deploy/check.sh
```

10. Monitoring: create a check at an outside monitor (e.g. healthchecks.io, expected every
    5 minutes) and set `MONITOR_PING_URL`. It alerts when pings stop or fail.

## Creating the customer

```bash
docker compose -f deploy/compose.yml --env-file deploy/.env run --rm migrate \
  node dist/cli/tenant-create.js --name "…" --slug … --owner-email …
```

Never run the seed script in production.

## Acceptance test on the server

Sign up through the invitation, add a branch with a lead and a backup contact, create a form,
send a request from the customer's page, check email and SMS, leave one unacknowledged until it
escalates, acknowledge through the link, import a sale, look at the overview.

## Updating

`bash deploy/update.sh` (backup, build, migrate, restart). Requests are not accepted for the
few seconds in between.

## Going back

- A release without a new migration: `git checkout <commit>`, then `up -d --build --wait`.
- With a migration: also restore the backup that `update.sh` made. Requests received since
  then are lost, so fix forward when you can.

## Restore

`bash deploy/restore.sh <file.dump.age> <age key file>`. Copy the key to the server for this
and delete it afterwards. Try a restore on a test machine before the first customer, then
every few months. After a restore, repeat erasures of customer data made since that backup.

Backups are kept `BACKUP_KEEP_DAYS` days (default 14); erased data disappears from them then.
