# Post-mortem: Checkout Outage — 2026-03-14

**Impact:** 47 minutes of failed checkouts, ~$180k GMV at risk, 2,300 affected orders.
**Severity:** SEV-1 · **Incident:** INC-2026-0314 · **Author:** dana.k

## Timeline
- 13:02 UTC — billing v2.14.0 migration ships (adds `ledger_audit` FK).
- 15:41 — payments-db deadlock rate begins climbing; alert fires as warning.
- 15:44 — on-call acks, misreads as routine batch contention, no action.
- 16:05 — deadlock rate crosses 40x baseline. Writers stall. SEV-1 declared.
- 16:19 — responder terminates lock leaders manually; writes resume.
- 16:33 — lock_timeout guard added; error budget burn stops.
- 16:48 — customer impact fully cleared.

## Root cause
The v2.14.0 migration created `ledger_audit(entry_id)` FK **without an index**
on the referencing column. Postgres takes a relation-level lock for the
duration of each unindexed FK check during concurrent settlement batches;
row-level conflicts escalated to table-level waits and deadlocked.

## What went well
- Alerting caught the anomaly before full writer stall.
- Runbook "PostgreSQL Deadlock Storm" mitigation (terminate leaders +
  lock_timeout) resolved the acute phase in under 15 minutes.

## Where we got lucky
A responder happened to recognize the pattern from INC-2025-1102. Automated
investigation would have surfaced the migration correlation in minutes.

## Action items
| # | Item | Status |
|---|------|--------|
| 1 | CI check: every FK gets a supporting index | done |
| 2 | Deadlock-rate alerts page at 10x baseline, not 40x | done |
| 3 | Migration runbook requires EXPLAIN review for hot tables | open |
