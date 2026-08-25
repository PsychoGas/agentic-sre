# Runbook: Message Queue Backlog

**Applies to:** notify-worker, worker-queue consumers
**Severity policy:** warning when lag >10k or oldest message age >10m; critical beyond SLO window
**Owner:** platform-oncall · **Last reviewed:** 2026-04-30 by dana.k

## Symptoms
- `QueueBacklogGrowing`; consumer lag climbs steadily across partitions.
- Logs: `consume lag=...`, `oldest_msg_age_min` rising, rebalance warnings.
- Downstream SLO (notification delivery <5min) breached.

## Triage
1. Is it volume or capacity? Compare produce rate vs consume rate.
2. Any stuck partitions? A single poisoned message stalls one partition only.
3. Recent deploys to consumers? Slow consumers often follow a latency
   regression in an downstream call inside the handler.

## Catch-up scaling
Consumers are stateless; scale aggressively — Kafka-style brokers rebalance in
seconds:

    kubectl -n prod scale deployment/notify-worker --replicas=10
    kubectl -n prod rollout status deployment/notify-worker --timeout=120s

Drain-rate math: with ~200 msg/s per replica, 48k backlog clears in ~25 min
at 10 replicas. Verify lag is falling before declaring recovery, then scale
back to floor once caught up.

## Poison messages
If lag freezes at a constant value, find the offending partition and inspect
the head message. Quarantine with the DLQ tool rather than skipping blindly:

    ./scripts/dlq-quarantine --topic notifications --partition <p>

## Escalation
Volume spikes from marketing campaigns are expected — coordinate with the
campaign calendar. Unexplained 6x+ volume may be a replay loop; check for
producer retries with identical message IDs.
