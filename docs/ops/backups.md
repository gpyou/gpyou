# Backups — Postgres

This project ships simple scripts to snapshot and restore the Postgres database.

- Backup script: `scripts/pg_backup.sh`
- Restore script: `scripts/pg_restore.sh`

## Nightly Cron

Run nightly on an ops host or in CI. Example crontab (UTC 03:15):

```
15 3 * * * PG_URL=postgres://user:pass@db:5432/app S3_BUCKET=s3://my-bucket/gpy/db ./scripts/pg_backup.sh >> /var/log/gpy-backup.log 2>&1
```

- Set `RETAIN_DAYS` to control local pruning (default 7).
- Prefer S3 bucket lifecycle policies for long‑term retention (e.g., 30/90 days).

## Manual Run

```
PG_URL=postgres://user:pass@localhost:5432/app ./scripts/pg_backup.sh
```

Produces a timestamped artifact in `backups/pgdump-YYYYmmdd-HHMMSS.sql.gz` and optionally uploads to the configured S3 prefix.

## Restore Drill

Quarterly, run a restore drill against a staging DB:

```
# Create a fresh staging database
createdb gpy_restore_test
# Restore latest artifact
PG_URL=postgres://user:pass@localhost:5432/gpy_restore_test ./scripts/pg_restore.sh backups/pgdump-YYYYmmdd-HHMMSS.sql.gz
# Sanity: check critical tables exist and counts are non‑zero
psql postgres://user:pass@localhost:5432/gpy_restore_test -c "select count(*) from llm_jobs;"
```

Document the drill outcome in your ops runbook with date, operator, and duration.

