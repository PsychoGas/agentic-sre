# Post-mortem: Redis Eviction Storm — 2026-05-02

**Impact:** 3h12m of elevated latency on order lookups; cache hit ratio 96% → 31%.
**Severity:** SEV-2 · **Incident:** INC-2026-0502 · **Author:** sam.t

## Timeline
- 09:14 UTC — web client v3.2 rollout completes (session library upgraded).
- 11:30 — Redis memory graph goes flat-topped at maxmemory=8G.
- 11:37 — hit-ratio collapse alert fires; origin DB CPU doubles.
- 12:02 — investigation finds zero TTLs on new session keys.
- 12:20 — volatile-lru policy + manual TTL backfill applied.
- 13:10 — hit ratio recovers to 94%; incident downgraded.
- 14:26 — maxmemory raised to 16G; monitoring confirms stable.

## Root cause
Client v3.2 replaced the session wrapper and dropped the default 24h TTL.
Every session key became immortal; Redis reached maxmemory and began evicting
hot keys while an unrelated KEYS-pattern scan amplified pressure.

## Lessons
- Client libraries must not silently change persistence semantics — add a
  contract test asserting TTL presence after write.
- Eviction metrics existed but were not alertable; they are now.
- The "Cache Hit-Rate Collapse" runbook produced the correct relief steps but
  was found only via tribal knowledge — it is now indexed in Sentinel.

## Action items
| # | Item | Status |
|---|------|--------|
| 1 | Contract test: session writes carry TTL | done |
| 2 | Alert on evicted_keys rate >100/s sustained 5m | done |
| 3 | Raise cache host headroom for fork+maxmemory overhead | done |
