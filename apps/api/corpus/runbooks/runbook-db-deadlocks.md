# Runbook: PostgreSQL Deadlock Storm

**Applies to:** payments-db, any primary Postgres datastore
**Severity policy:** critical when deadlock rate exceeds 20x baseline or writes fail
**Owner:** data-oncall · **Last reviewed:** 2026-05-30 by ravi.p

## Symptoms
- `DatabaseDeadlockSpike` fires; `pg_stat_database.deadlocks` delta spikes.
- Application logs show `ERROR deadlock detected`, `statement timeout`,
  and connection-pool exhaustion from writers.
- Payment settlement batches fail with rollback storms.

## Diagnosis
Identify the blocking chain before killing anything:

    SELECT pid, wait_event_type, state,
           left(query, 80) AS query_head
    FROM pg_stat_activity
    WHERE wait_event_type = 'Lock'
    ORDER BY query_start;

Cross-check `pg_locks` for `relation` level locks on the tables named in the
deadlock error (row locks do not cascade; relation locks indicate escalation).

## Immediate mitigation
Terminate the transaction leaders holding the lock graph, then cap lock wait
time so future conflicts fail fast instead of cascading:

    psql -h <host> -U dba -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE state='active' AND query LIKE '%<table>%' AND wait_event_type='Lock';"
    psql -h <host> -U dba -c "ALTER DATABASE payments SET lock_timeout='2s';"

Expect a brief burst of application errors as blocked transactions abort; this
is preferable to a full writer stall.

## Root-cause follow-up
Deadlock storms almost always trace to a schema change that removed or
invalidated an index, forcing sequential scans while holding row locks long
enough to escalate. Check the most recent migration against
`pg_stat_user_indexes.idx_scan` deltas. File a DDL revert PR within 24h.

## Do not
- Do not restart the database primary during business hours.
- Do not raise lock_timeout above 5s — it converts deadlocks into outages.
