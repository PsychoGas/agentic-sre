# Runbook: Memory Leak Containment

**Applies to:** orders-service, any JVM/Node stateless service
**Severity policy:** warning when RSS grows >50MB/h for 3h, critical at 90% of limit
**Owner:** app-oncall · **Last reviewed:** 2026-02-11 by sam.t

## Symptoms
- `MemoryLeakDetected`: monotonic RSS growth that survives GC.
- Logs show long GC pauses (`gc pause ... exceeded budget`), `old_gen` above 90%.
- Pods eventually OOMKilled on a predictable cadence (e.g. every ~14h).

## Confirm the leak pattern
1. Graph `container_memory_rss` over 24h — a leak is a sawtooth with rising floor.
2. Correlate the slope start time with the deploy log. A new slope = new code.
3. Heap dumps: enable on next cycle via `JVM_HEAP_DUMP_ON_OOM=true`.

## Containment (immediate)
A rolling restart reclaims leaked memory and buys days of runway:

    kubectl -n prod set resources deployment/orders-service --limits=memory=3Gi
    kubectl -n prod rollout restart deployment/orders-service
    kubectl -n prod rollout status deployment/orders-service --timeout=180s

Raising the limit first prevents a restart stampede from tripping OOM during
warm-up. Expect pods to come back at baseline RSS.

## Real fix
Leaks are fixed in code, not in Kubernetes. Open an incident-linked ticket,
attach the heap-dump analysis, and track the offending release for rollback or
patch. Do not schedule recurring restarts as a "fix" — that is debt.

## Escalation
If restarts do not stabilize RSS within two cycles, suspect external memory
(mmap of large files, gRPC buffers) — page the platform team with the graphs.
