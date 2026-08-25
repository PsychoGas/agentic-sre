# Runbook: Disk Pressure on Datastores

**Applies to:** payments-db, search-indexer volumes
**Severity policy:** warning at 80%, critical at 90% (WAL integrity risk below 10% free)
**Owner:** data-oncall · **Last reviewed:** 2026-06-02 by ravi.p

## Symptoms
- `DiskPressureCritical`; `node_filesystem_avail_bytes` under threshold.
- Postgres logs: `could not write WAL segment ... no space left on device`.
- Archive commands retrying (`archive_command retry ... failed rc=1`).

## Immediate triage
1. Identify the fastest-growing directory: `du -xh --max-depth=2 /pgdata | sort -h | tail`.
2. Check WAL accumulation vs archival lag: `SELECT pg_current_wal_lsn();`
3. Free safe space if above 85%: remove completed base backups older than 7d.

## Volume expansion (preferred)
Expand the EBS volume via Terraform; storage-gp3 supports online resize and
the filesystem grows without restart:

    # envs/prod/db.tf -> aws_ebs_volume.payments_data
    allocated_storage = 400   # was 200

Apply through the normal pipeline. The DBA pipeline watches for volume changes
and runs `RESIZE FS` automatically. Never resize down — shrinking requires a
snapshot + recreate and downtime.

## Aftercare
- Verify checkpoint age returns under 5 minutes.
- Re-enable any paused cron jobs (settlement export pauses itself at 88%).
- File capacity review: growth exceeded forecast by 2x this quarter.

## Escalation
If free space drops below 8% before the expansion lands, stop non-critical
writes: `psql -c "ALTER SYSTEM SET default_transaction_read_only = on;"` and
page data-oncall lead. Read-only mode is reversible and preserves WAL integrity.
