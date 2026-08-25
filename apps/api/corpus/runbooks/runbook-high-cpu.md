# Runbook: High CPU Usage

**Applies to:** api-gateway, orders-service, any stateless edge service
**Severity policy:** warning at >85% sustained 10m, critical at >95% sustained 5m
**Owner:** platform-oncall · **Last reviewed:** 2026-04-18 by dana.k

## Symptoms
- `HighCPUUsage` alert from the `node_exporter:cpu_util` recording rule.
- p99 latency climbs past the 500ms budget; upstream pools report saturation.
- Request queue overflow counters increment (`dropped=` lines in gateway logs).

## Triage checklist
1. Confirm scope: is one replica hot or all replicas? (`kubectl top pods`)
2. Check for a traffic surge: compare requests/sec against the 7-day baseline.
3. Check for a recent deploy: `kubectl rollout history deployment/<svc>`.
4. Inspect logs for queue overflow or retry storms — retries amplify load.

## Scale-out procedure
Stateless services are safe to scale horizontally. Never exceed 12 replicas on
api-gateway: the NodePort conntrack table saturates above that.

    kubectl -n prod scale deployment/api-gateway --replicas=6
    kubectl -n prod rollout status deployment/api-gateway --timeout=120s

Verify recovery:

- CPU falls below 70% within 4 minutes.
- `request_queue_overflow_total` rate returns to zero.
- p99 latency re-enters budget.

## When NOT to scale out
If CPU is high on **one** pod only, suspect a hot shard or an unbounded cache.
Scale-out masks the symptom; page the owning team instead.

## Escalation
If scaling does not relieve pressure within 10 minutes, enable the emergency
load-shedding profile: `kubectl -n prod set env deploy/api-gateway SHED_PROFILE=aggressive`.
