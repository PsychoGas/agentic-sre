/**
 * The Simulated Infrastructure World
 * ----------------------------------
 * A deterministic, in-memory fleet that behaves like a small production estate.
 * Every service owns a rolling log ring-buffer and a metrics time-series.
 * Fault scenarios mutate both, giving the agent something real to investigate.
 */
import type { ServiceHealth } from "@sentinel/shared";

export interface ServiceSpec {
  name: string;
  role: string;
  replicas: number;
  logLineTemplate: (tick: number) => LogLine;
}

export interface LogLine {
  ts: string;
  level: "INFO" | "WARN" | "ERROR" | "FATAL";
  service: string;
  msg: string;
  raw: string;
}

const iso = (d: Date) => d.toISOString();

function line(
  service: string,
  level: LogLine["level"],
  msg: string,
  at = new Date(),
): LogLine {
  return {
    ts: iso(at),
    level,
    service,
    msg,
    raw: `${iso(at)} ${level.padEnd(5)} [${service}] ${msg}`,
  };
}

export const FLEET: ServiceSpec[] = [
  {
    name: "api-gateway",
    role: "edge",
    replicas: 3,
    logLineTemplate: (t) =>
      line("api-gateway", t % 37 === 0 ? "WARN" : "INFO", `GET /v1/orders 200 ${12 + (t % 9)}ms`),
  },
  {
    name: "auth-service",
    role: "core",
    replicas: 2,
    logLineTemplate: (t) =>
      line("auth-service", "INFO", `token issued sub=usr_${1000 + (t % 50)} ttl=3600s`),
  },
  {
    name: "payments-db",
    role: "datastore",
    replicas: 1,
    logLineTemplate: (t) =>
      line(
        "payments-db",
        t % 53 === 0 ? "WARN" : "INFO",
        `checkpoint complete wal_seq=${90_000 + t} duration=${40 + (t % 30)}ms`,
      ),
  },
  {
    name: "orders-service",
    role: "core",
    replicas: 3,
    logLineTemplate: (t) =>
      line("orders-service", "INFO", `order o_${t % 500} created items=${1 + (t % 4)}`),
  },
  {
    name: "cache-redis",
    role: "cache",
    replicas: 1,
    logLineTemplate: (t) =>
      line("cache-redis", "INFO", `keyspace hits=${4000 + (t % 300)} misses=${120 + (t % 40)}`),
  },
  {
    name: "worker-queue",
    role: "async",
    replicas: 4,
    logLineTemplate: (t) =>
      line("worker-queue", "INFO", `job j_${t % 900} done queue_depth=${10 + (t % 15)}`),
  },
  {
    name: "notify-worker",
    role: "async",
    replicas: 2,
    logLineTemplate: (t) => line("notify-worker", "INFO", `email queued id=e_${t % 700}`),
  },
  {
    name: "search-indexer",
    role: "batch",
    replicas: 1,
    logLineTemplate: (t) => line("search-indexer", "INFO", `index segment s_${t} committed docs=${250 + (t % 80)}`),
  },
];

export const SERVICE_NAMES = FLEET.map((f) => f.name);

/** Baseline healthy metrics per role — scenarios push these out of band. */
export function baselineHealth(spec: ServiceSpec): ServiceHealth {
  return {
    service: spec.name,
    role: spec.role,
    cpu: spec.role === "edge" ? 38 : 24,
    memory: spec.role === "datastore" ? 61 : 42,
    p99LatencyMs: spec.role === "edge" ? 180 : 90,
    errorRate: 0.002,
    replicas: spec.replicas,
    healthy: true,
  };
}
