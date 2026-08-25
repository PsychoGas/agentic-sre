# Runbook: OOM Kill Loop

**Applies to:** worker-queue, any batch consumer
**Severity policy:** critical on 3+ restarts in 10m with reason=OOMKilled
**Owner:** app-oncall · **Last reviewed:** 2026-03-22 by sam.t

## Symptoms
- `PodOOMKillLoop`; pods cycle CrashLoopBackOff with `exit_code=137`.
- Logs show `SIGKILL ... reason=OOMKilled` and lost leases mid-job.
- Queue depth grows while consumers are down (backpressure cascade).

## Diagnosis
1. `kubectl describe pod` — confirm `Last State: OOMKilled`, note RSS at kill.
2. Compare working set against the memory limit: a healthy service peaks at
   ~70% of limit; crash-loopers hit 100%.
3. Identify the burst behavior: fan-out jobs that load whole batches into
   memory are the usual suspect after a consumer upgrade.

## Limit correction
Raise the limit to 4x the observed kill RSS, then restart cleanly:

    kubectl -n prod set resources deployment/worker-queue --limits=memory=2Gi --requests=memory=1Gi
    kubectl -n prod rollout restart deployment/worker-queue
    kubectl -n prod rollout status deployment/worker-queue --timeout=180s

Requests should be set near steady-state usage so the scheduler packs honestly.

## Follow-up
A limit raise is containment. The owning team must profile the batch path
(stream instead of buffer) or make batch size adaptive. Re-check after the next
release: if RSS still trends toward the new limit, page app-oncall lead.

## Do not
- Do not remove limits entirely "temporarily" — unbounded workers take down nodes.
