/**
 * Fault scenarios — the ground truth of the simulation.
 * Each scenario knows how to mutate logs/metrics AND carries the canonical
 * diagnosis + fix that a correct investigation should converge on.
 */
import type { FixKind, Severity } from "@sentinel/shared";

export interface FaultScenario {
  id: string;
  alertName: string;
  severity: Severity;
  service: string;
  summary: string;
  description: string;
  /** ERROR/WARN lines injected into the service log stream. */
  logSignatures: (t: number) => string[];
  /** Steady-state WARN noise so logs feel alive. */
  ambientWarn?: () => string | null;
  metrics: { cpu?: number; memory?: number; latencyMul?: number; errorRate?: number };
  groundTruth: {
    rootCause: string;
    runbookPath: string;
    runbookSection: string;
    fixKind: FixKind;
    intent: string;
    script: string;
    rollback: string;
    risk: "low" | "medium" | "high";
  };
  keywords: string[];
}

export const SCENARIOS: FaultScenario[] = [
  {
    id: "HIGH_CPU",
    alertName: "HighCPUUsage",
    severity: "warning",
    service: "api-gateway",
    summary: "CPU usage above 90% for 10 minutes",
    description:
      "api-gateway pods are pegging CPU (>90%) across all replicas. Latency SLO at risk.",
    logSignatures: (t) => [
      `WARN upstream pool saturated conns=${1800 + t} of 2000`,
      `ERROR request queue overflow dropped=14 route=/v1/orders`,
    ],
    ambientWarn: () => `WARN p99 latency ${950 + (Date.now() % 400)}ms exceeds 500ms budget`,
    metrics: { cpu: 94, memory: 58, latencyMul: 5.5, errorRate: 0.06 },
    groundTruth: {
      rootCause:
        "Traffic surge exceeded the fixed replica count; the 3-replica ceiling saturates connection pools and the request queue starts dropping.",
      runbookPath: "runbooks/runbook-high-cpu.md",
      runbookSection: "Scale-out procedure",
      fixKind: "cli",
      intent: "Scale api-gateway from 3 to 6 replicas to absorb the load spike",
      script:
        "kubectl -n prod scale deployment/api-gateway --replicas=6\nkubectl -n prod rollout status deployment/api-gateway --timeout=120s",
      rollback: "kubectl -n prod scale deployment/api-gateway --replicas=3",
      risk: "low",
    },
    keywords: ["cpu", "scale", "replicas", "saturation", "queue"],
  },
  {
    id: "DB_DEADLOCK",
    alertName: "DatabaseDeadlockSpike",
    severity: "critical",
    service: "payments-db",
    summary: "Deadlock rate 40x baseline on payments-db",
    description:
      "Postgres detected 128 deadlocks/min involving ledger_entries and ledger_audit tables. Payment writes are failing.",
    logSignatures: (t) => [
      `ERROR deadlock detected process=ledger-writer-2 waiting on txnid=4492011 relation=ledger_entries`,
      `ERROR statement timeout cancelled statement UPDATE ledger_entries SET balance=... pid=${4200 + (t % 60)}`,
      "FATAL too many connections from app payments-api pool=primary",
    ],
    metrics: { cpu: 71, memory: 74, latencyMul: 8, errorRate: 0.22 },
    groundTruth: {
      rootCause:
        "The v2.14.0 billing migration introduced an unindexed FK on ledger_audit, forcing lock escalation from row to table level during concurrent settlement batches.",
      runbookPath: "runbooks/runbook-db-deadlocks.md",
      runbookSection: "Immediate mitigation",
      fixKind: "cli",
      intent: "Terminate blocking transaction leaders and set lock_timeout to shed the deadlock storm",
      script:
        "psql -h payments-db.prod -U dba -c \"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE state='active' AND query LIKE '%ledger_entries%' AND wait_event_type='Lock';\"\npsql -h payments-db.prod -U dba -c \"ALTER DATABASE payments SET lock_timeout='2s';\"",
      rollback: "psql -h payments-db.prod -U dba -c \"ALTER DATABASE payments RESET lock_timeout;\"",
      risk: "medium",
    },
    keywords: ["deadlock", "postgres", "lock", "database", "ledger"],
  },
  {
    id: "MEMORY_LEAK",
    alertName: "MemoryLeakDetected",
    severity: "warning",
    service: "orders-service",
    summary: "RSS growing 80MB/hour, approaching limit",
    description:
      "orders-service heap grows monotonically after v2.13.1 deploy. Pods OOMKilled every ~14h.",
    logSignatures: () => [
      "ERROR gc pause 1.8s exceeded budget old_gen=97% rss=1890Mi/2048Mi",
      "WARN heap growth non-linear after order.batch.subscribe leak_suspect=true",
    ],
    metrics: { cpu: 44, memory: 93, latencyMul: 2.1, errorRate: 0.03 },
    groundTruth: {
      rootCause:
        "Unbounded in-process LRU added in orders-service v2.13.1 retains completed order objects; RSS climbs until the 2Gi cgroup limit kills the pod.",
      runbookPath: "runbooks/runbook-memory-leak.md",
      runbookSection: "Containment (immediate)",
      fixKind: "cli",
      intent: "Rolling restart orders-service to reclaim leaked heap, then raise the memory limit as headroom",
      script:
        "kubectl -n prod set resources deployment/orders-service --limits=memory=3Gi\nkubectl -n prod rollout restart deployment/orders-service\nkubectl -n prod rollout status deployment/orders-service --timeout=180s",
      rollback: "kubectl -n prod set resources deployment/orders-service --limits=memory=2Gi",
      risk: "low",
    },
    keywords: ["memory", "leak", "oom", "heap", "rss"],
  },
];

SCENARIOS.push(
  {
    id: "DISK_PRESSURE",
    alertName: "DiskPressureCritical",
    severity: "critical",
    service: "payments-db",
    summary: "Data volume 92% full, WAL growth outpacing archival",
    description:
      "/pgdata on payments-db is at 92% capacity. WAL segments cannot checkpoint cleanly below 10% free.",
    logSignatures: () => [
      "ERROR could not write WAL segment wal_seq=99841 no space left on device",
      "WARN archive_command retry 3/5 failed rc=1 dest=s3://pg-archive/prod",
    ],
    metrics: { cpu: 52, memory: 66, latencyMul: 6, errorRate: 0.18 },
    groundTruth: {
      rootCause:
        "Monthly settlement export doubled WAL retention demand; the volume provisioned at 200GB cannot absorb the archival lag.",
      runbookPath: "runbooks/runbook-disk-pressure.md",
      runbookSection: "Volume expansion",
      fixKind: "terraform",
      intent: "Expand payments-db EBS volume 200GB to 400GB via Terraform (online resize)",
      script: [
        "# sentinel-fix: payments-db volume expansion",
        "# envs/prod/db.tf -> aws_ebs_volume.payments_data",
        "allocated_storage = 400   # was 200",
        "multi_attach_enabled = false",
      ].join("\n"),
      rollback: "git revert <db.tf commit> && terraform apply   # storage shrinks require snapshot+recreate",
      risk: "medium",
    },
    keywords: ["disk", "volume", "storage", "wal", "space"],
  },
  {
    id: "CERT_EXPIRY",
    alertName: "TLSCertificateExpiring",
    severity: "warning",
    service: "api-gateway",
    summary: "Edge TLS cert expires in 36 hours",
    description:
      "Certificate *.api.sentinel.internal expires in 36h. Cert-manager renewal has failed twice.",
    logSignatures: () => [
      "ERROR acme challenge failed order=https://acme-v02/order/9912 dns_propagation_timeout",
      "WARN tls secret ingress-tls not_after=-36h renewal_pending=true",
    ],
    metrics: { cpu: 31, memory: 40 },
    groundTruth: {
      rootCause:
        "cert-manager's DNS-01 solver token expired after the Route53 credential rotation; renewals silently fail since Sunday's cron change.",
      runbookPath: "runbooks/runbook-cert-expiry.md",
      runbookSection: "Forced renewal",
      fixKind: "cli",
      intent: "Trigger a cert-manager renewal request for the edge TLS certificate",
      script:
        "kubectl -n ingress cert-manager renew ingress-tls --force\nkubectl -n ingress get certificate ingress-tls -o jsonpath='{.status.notAfter}'",
      rollback: "# none required — renewal is idempotent",
      risk: "low",
    },
    keywords: ["certificate", "tls", "expiry", "cert", "acme"],
  },
  {
    id: "CACHE_THRASH",
    alertName: "CacheHitRateCollapse",
    severity: "warning",
    service: "cache-redis",
    summary: "Cache hit ratio fell from 96% to 41%",
    description:
      "Redis evicting keys at ~9k/min after maxmemory was reached; origin databases absorbing full read amplification.",
    logSignatures: (t) => [
      `WARNING evictions escalating evicted=${8000 + (t % 900)} used_memory=7.9G maxmemory=8G policy=allkeys-lru`,
      "WARNING slow command KEYS pattern=session:* duration=1.2s client=orders-service",
    ],
    metrics: { cpu: 63, memory: 97, latencyMul: 3.2, errorRate: 0.05 },
    groundTruth: {
      rootCause:
        "Session TTLs were removed in the v3.2 client rollout, so every session key persists forever; Redis hits maxmemory and evicts hot keys under sustained KEYS scans.",
      runbookPath: "runbooks/runbook-cache-thrash.md",
      runbookSection: "Immediate relief",
      fixKind: "cli",
      intent: "Raise Redis maxmemory to 16G and restore a 24h TTL policy on session keys",
      script:
        "redis-cli -h cache-redis.prod CONFIG SET maxmemory 16gb\nredis-cli -h cache-redis.prod CONFIG SET maxmemory-policy volatile-lru\nredis-cli -h cache-redis.prod --scan --pattern 'session:*' | xargs -n100 redis-cli -h cache-redis.prod EXPIRE 86400",
      rollback: "redis-cli -h cache-redis.prod CONFIG SET maxmemory 8gb && redis-cli -h cache-redis.prod CONFIG SET maxmemory-policy allkeys-lru",
      risk: "medium",
    },
    keywords: ["cache", "eviction", "memory", "ttl", "hit"],
  },
  {
    id: "OOM_KILL_LOOP",
    alertName: "PodOOMKillLoop",
    severity: "critical",
    service: "worker-queue",
    summary: "worker-queue pods OOMKilled 12 times in 30 minutes",
    description:
      "Crash-looping workers exhaust the 512Mi limit during fan-out bursts; queue depth grows while consumers die.",
    logSignatures: () => [
      "FATAL worker killed signal=SIGKILL exit_code=137 reason=OOMKilled rss=509Mi/512Mi",
      "ERROR lease lost mid-job job=j_8841 requeue=true attempt=7",
    ],
    metrics: { cpu: 77, memory: 99, latencyMul: 4, errorRate: 0.15 },
    groundTruth: {
      rootCause:
        "Fan-out burst jobs allocate full batch payloads in memory since the v0.9.4 consumer upgrade; the historical 512Mi limit no longer fits the working set.",
      runbookPath: "runbooks/runbook-oom-kill-loop.md",
      runbookSection: "Limit correction",
      fixKind: "cli",
      intent: "Raise worker-queue memory limit to 2Gi and restart the deployment to clear the crash loop",
      script:
        "kubectl -n prod set resources deployment/worker-queue --limits=memory=2Gi --requests=memory=1Gi\nkubectl -n prod rollout restart deployment/worker-queue\nkubectl -n prod rollout status deployment/worker-queue --timeout=180s",
      rollback: "kubectl -n prod set resources deployment/worker-queue --limits=memory=512Mi --requests=memory=256Mi",
      risk: "low",
    },
    keywords: ["oom", "killed", "crashloop", "limit", "memory"],
  },
  {
    id: "QUEUE_BACKLOG",
    alertName: "QueueBacklogGrowing",
    severity: "critical",
    service: "notify-worker",
    summary: "Notification queue backlog at 48k and climbing",
    description:
      "Consumer lag exceeds 45k messages with only 2 replicas; customer notifications delayed beyond the 5-minute SLO.",
    logSignatures: (t) => [
      `ERROR consume lag=${48000 + t} partition=3 oldest_msg_age_min=22`,
      "WARN heartbeat missed interval=10s rebalance_in_progress=true",
    ],
    metrics: { cpu: 58, memory: 61, latencyMul: 2.4, errorRate: 0.04 },
    groundTruth: {
      rootCause:
        "A marketing campaign multiplied outbound notification volume 6x overnight; static 2-replica autoscaling floor cannot track the burst.",
      runbookPath: "runbooks/runbook-queue-backlog.md",
      runbookSection: "Catch-up scaling",
      fixKind: "cli",
      intent: "Scale notify-worker from 2 to 10 replicas to drain the backlog inside the SLO window",
      script:
        "kubectl -n prod scale deployment/notify-worker --replicas=10\nkubectl -n prod rollout status deployment/notify-worker --timeout=120s",
      rollback: "kubectl -n prod scale deployment/notify-worker --replicas=2",
      risk: "low",
    },
    keywords: ["queue", "backlog", "lag", "scale", "consumer"],
  },
);
