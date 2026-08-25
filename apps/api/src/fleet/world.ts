/**
 * FleetWorld — mutable state of the simulated estate.
 * A background "tick" advances every service's logs/metrics; active fault
 * scenarios bend both away from baseline. Query APIs mirror what real
 * observability tools would expose to an on-call engineer.
 */
import { randomUUID } from "node:crypto";
import type { ServiceHealth } from "@sentinel/shared";
import { FLEET, baselineHealth, type LogLine } from "./services.js";
import { SCENARIOS, type FaultScenario } from "./scenarios.js";

const LOG_CAPACITY = 400;

interface ServiceState {
  spec: (typeof FLEET)[number];
  logs: LogLine[];
  health: ServiceHealth;
  tick: number;
}

export class FleetWorld {
  private services = new Map<string, ServiceState>();
  private activeScenarios = new Map<string /*scenarioId*/, FaultScenario>();
  private listeners = new Set<(line: LogLine) => void>();
  private timer: NodeJS.Timeout | null = null;
  readonly startedAt = new Date();

  constructor() {
    for (const spec of FLEET) {
      const st: ServiceState = {
        spec,
        logs: [],
        health: baselineHealth(spec),
        tick: Math.floor(Math.random() * 500),
      };
      this.services.set(spec.name, st);
    }
    // Pre-seed history so `fetch_logs` has depth before any alert fires.
    for (const st of this.services.values()) {
      for (let i = LOG_CAPACITY / 2; i > 0; i--) this.advanceService(st);
    }
  }

  start(intervalMs = 1500): void {
    if (this.timer) return;
    this.timer = setInterval(() => this.tick(), intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  onLog(cb: (line: LogLine) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Advance one service by one tick. */
  private advanceService(st: ServiceState): void {
    st.tick += 1;
    const t = st.tick;
    let l = st.spec.logLineTemplate(t);
    st.logs.push(l);

    // Scenario-specific noise
    for (const sc of this.activeScenarios.values()) {
      if (sc.service !== st.spec.name) continue;
      const sigs = sc.logSignatures(t);
      const sig = sigs[t % sigs.length] ?? sigs[0] ?? "WARN scenario noise";
      l = {
        ts: new Date().toISOString(),
        level: sig.startsWith("FATAL") ? "FATAL" : sig.startsWith("ERROR") ? "ERROR" : "WARN",
        service: st.spec.name,
        msg: sig,
        raw: `${new Date().toISOString()} ${sig.slice(0, 4).trim().padEnd(5)} [${st.spec.name}] ${sig.replace(/^\w+\s/, "")}`,
      };
      st.logs.push(l);
      const amb = sc.ambientWarn?.();
      if (amb && t % 3 === 0) {
        st.logs.push({
          ts: new Date().toISOString(),
          level: "WARN",
          service: st.spec.name,
          msg: amb,
          raw: `${new Date().toISOString()} WARN  [${st.spec.name}] ${amb}`,
        });
      }
    }
    while (st.logs.length > LOG_CAPACITY) st.logs.shift();
    for (const line of st.logs.slice(-2)) for (const cb of this.listeners) cb(line);
  }

  tick(): void {
    for (const st of this.services.values()) {
      this.advanceService(st);
      this.updateHealth(st);
    }
  }

  private updateHealth(st: ServiceState): void {
    const base = baselineHealth(st.spec);
    let cpu = base.cpu + Math.sin(st.tick / 7) * 4;
    let memory = base.memory + Math.cos(st.tick / 11) * 3;
    let latency = base.p99LatencyMs + (st.tick % 5) * 6;
    let errRate = base.errorRate;
    for (const sc of this.activeScenarios.values()) {
      if (sc.service !== st.spec.name) continue;
      cpu = sc.metrics.cpu ?? cpu;
      memory = sc.metrics.memory ?? memory;
      latency = base.p99LatencyMs * (sc.metrics.latencyMul ?? 1);
      errRate = sc.metrics.errorRate ?? errRate;
    }
    st.health = {
      ...st.health,
      cpu: Math.round(cpu * 10) / 10,
      memory: Math.round(memory * 10) / 10,
      p99LatencyMs: Math.round(latency),
      errorRate: Math.round(errRate * 1000) / 1000,
      healthy: cpu < 85 && memory < 90 && errRate < 0.1,
    };
  }

  /* ─────────────── Query surface (agent tools) ─────────────── */

  getLogs(service: string, lines = 50, grep?: string): LogLine[] {
    const st = this.services.get(service);
    if (!st) return [];
    let out = st.logs.slice(-Math.min(lines, LOG_CAPACITY));
    if (grep) {
      const re = new RegExp(grep, "i");
      out = out.filter((l) => re.test(l.raw));
    }
    return out;
  }

  getHealth(): ServiceHealth[] {
    return [...this.services.values()].map((s) => s.health);
  }

  getServiceHealth(service: string): ServiceHealth | undefined {
    return this.services.get(service)?.health;
  }

  serviceExists(service: string): boolean {
    return this.services.has(service);
  }

  /* ─────────────── Scenario control ─────────────── */

  activateScenario(scenarioId: string): FaultScenario | undefined {
    const sc = SCENARIOS.find((s) => s.id === scenarioId);
    if (!sc) return undefined;
    this.activeScenarios.set(sc.id, sc);
    this.tick();
    return sc;
  }

  clearScenarios(): void {
    this.activeScenarios.clear();
    this.tick();
  }

  activeScenarioFor(service: string): FaultScenario | undefined {
    for (const sc of this.activeScenarios.values()) if (sc.service === service) return sc;
    return undefined;
  }

  get active(): string[] {
    return [...this.activeScenarios.keys()];
  }
}

/** Singleton used by routes/agent/executor. */
export const world = new FleetWorld();
export function newId(prefix: string): string {
  return `${prefix}-${randomUUID().slice(0, 8)}`;
}
