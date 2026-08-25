# Runbook: Cache Hit-Rate Collapse

**Applies to:** cache-redis, session stores
**Severity policy:** warning when hit ratio drops >20 points in 15m
**Owner:** app-oncall · **Last reviewed:** 2026-05-09 by sam.t

## Symptoms
- `CacheHitRateCollapse`; hit ratio falls from ~96% toward 40%.
- Redis logs: `evictions escalating`, `used_memory` pinned at `maxmemory`.
- Origin DB CPU doubles from read amplification.

## Triage
1. Confirm eviction pressure: `redis-cli INFO stats | grep evicted_keys`
2. Identify memory hogs: `redis-cli --bigkeys` and `MEMORY USAGE session:*`.
3. Look for missing TTLs: keys with no expiry after a client library upgrade
   is the classic cause (v3.2 client dropped default session TTLs).

## Immediate relief
Raise maxmemory if headroom exists on the host, switch to volatile-lru so
TTL-less keys cannot starve hot data, then backfill expiries on the offending
keyspace:

    redis-cli -h cache-redis.prod CONFIG SET maxmemory 16gb
    redis-cli -h cache-redis.prod CONFIG SET maxmemory-policy volatile-lru
    redis-cli -h cache-redis.prod --scan --pattern 'session:*' | xargs -n100 redis-cli -h cache-redis.prod EXPIRE 86400

## Root-cause follow-up
A client-side change removed key TTLs — that code must ship a fix within the
week or the relief measures become permanent load. Track via incident link.
Beware: `volatile-lru` with zero TTL keys behaves like no-eviction; verify
expiries are landing before relying on it.

## Do not
- Do not FLUSHALL to "clear pressure" — you will stampede the origin DB.
- Do not raise maxmemory beyond host capacity minus 2GB for fork overhead.
