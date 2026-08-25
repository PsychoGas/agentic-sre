/**
 * Pipeline — the spine. Alert in → investigation → proposal → human decision
 * → guarded execution → resolution. Every state change is persisted and
 * broadcast on SSE.
 */
import { randomUUID } from "node:crypto";
import type {
  AgentStep,
  Alert,
  Execution,
  ExecutionLine,
  Incident,
  Proposal,
} from "@sentinel/shared";
import { incidentStore, stepStore, proposalStore, executionStore } from "./persist/incidents.js";
import { audit } from "./persist/db.js";
import { hub } from "./events/hub.js";
import { world, newId } from "./fleet/world.js";
import { config, providerChain, type ProviderConfig } from "./config.js";
import { makeAdapter } from "./agent/llm.js";
import { SentinelBrain } from "./agent/sentinel.js";
import { AgentRunner } from "./agent/loop.js";
import { analyzeScript } from "./executor/safety.js";
import { buildSimulatedOutput, allowlistCheck, runStrictStatement } from "./executor/engine.js";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function fingerprint(alert: Alert): string {
  return [alert.service, alert.name].join("::");
}

export const pipeline = {
  /** Entry point for the webhook. Returns the (possibly duplicate) incident. */
  ingest(alert: Alert): { incident: Incident; duplicate: boolean } {
    const existing = incidentStore.findActiveByFingerprint(fingerprint(alert));
    if (existing) return { incident: existing, duplicate: true };

    const now = new Date().toISOString();
    const incident: Incident = {
      id: `INC-${randomUUID().slice(0, 8).toUpperCase()}`,
      alert,
      status: "investigating",
      createdAt: now,
      updatedAt: now,
      title: `${alert.name} · ${alert.service}`,
    };
    incidentStore.insert(incident);
    audit("system", "incident.created", incident.id, { service: alert.service, severity: alert.severity });
    hub.emit("incident.created", { incident });

    // Fire-and-forget: investigation streams progress over SSE.
    void this.investigate(incident.id).catch((err) =>
      console.error(`[pipeline] investigate ${incident.id} crashed:`, err),
    );
    return { incident, duplicate: false };
  },

  async investigate(incidentId: string): Promise<void> {
    const incident = incidentStore.get(incidentId);
    if (!incident) return;

    // Provider failover chain: try each remote brain in order; the
    // deterministic Sentinel engine is the always-available last resort.
    const chain = providerChain();
    const attempts: string[] = [];
    let outcome = null;

    for (const cfg of chain) {
      const adapter = makeAdapter(cfg) ?? new SentinelBrain();
      try {
        const attempt = await new AgentRunner(adapter).investigate(incident);
        if (attempt.proposal || adapter.id === "sentinel") {
          outcome = attempt;
          break;
        }
        attempts.push(`${adapter.id}: ${attempt.error ?? "no proposal"}`);
        // Non-sentinel brains can fail (rate limits, unparsable output) —
        // persist their partial trace so the UI shows the attempt.
        for (const step of attempt.steps) {
          stepStore.add(incidentId, step);
          hub.emit("agent.step", { incidentId, step });
        }
        console.warn(`[pipeline] ${incidentId} failover from ${adapter.id}: ${attempt.error}`);
      } catch (err) {
        attempts.push(`${adapter.id}: ${(err as Error).message}`);
        console.warn(`[pipeline] ${incidentId} provider ${adapter.id} crashed:`, err);
      }
    }

    if (!outcome) {
      incidentStore.setStatus(incidentId, "failed");
      const failed = incidentStore.get(incidentId)!;
      audit("agent", "investigation.failed", incidentId, { error: attempts.join(" | ") });
      hub.emit("incident.updated", { incident: failed });
      return;
    }

    for (const step of outcome.steps) {
      stepStore.add(incidentId, step);
      hub.emit("agent.step", { incidentId, step });
    }

    if (!outcome.proposal) {
      incidentStore.setStatus(incidentId, "failed");
      const failed = incidentStore.get(incidentId)!;
      audit("agent", "investigation.failed", incidentId, { error: outcome.error ?? "unknown" });
      hub.emit("incident.updated", { incident: failed });
      return;
    }

    const proposal = outcome.proposal;
    // Safety analysis travels WITH the proposal so the approver sees the
    // verdict before deciding — not only after execution.
    const safety = analyzeScript(proposal.fix.script);
    proposal.safety = safety;
    if (safety.verdict === "block") {
      // The agent proposed something hostile — refuse to surface it for approval.
      incidentStore.setStatus(incidentId, "failed");
      const failed = incidentStore.get(incidentId)!;
      audit("safety", "proposal.blocked", incidentId, safety);
      hub.emit("incident.updated", { incident: failed });
      return;
    }
    proposalStore.save(proposal);
    incidentStore.setStatus(incidentId, "awaiting_approval");
    const updated = incidentStore.get(incidentId)!;
    audit("agent", "proposal.ready", incidentId, { proposalId: proposal.id, confidence: proposal.confidence });
    hub.emit("incident.updated", { incident: updated });
    hub.emit("proposal.ready", { incidentId, proposal });
  },

  approve(incidentId: string, approver: string): { execution: Execution } | { error: string } {
    const incident = incidentStore.get(incidentId);
    if (!incident || incident.status !== "awaiting_approval") return { error: "Incident is not awaiting approval" };
    const proposal = proposalStore.forIncident(incidentId);
    if (!proposal) return { error: "No proposal on record" };

    const safety = analyzeScript(proposal.fix.script);
    if (safety.verdict === "block") return { error: `Safety gate blocked: ${safety.blockedReasons.join("; ")}` };

    const execution: Execution = {
      id: `EXE-${randomUUID().slice(0, 8).toUpperCase()}`,
      incidentId,
      proposalId: proposal.id,
      status: "queued",
      mode: config.executionMode as Execution["mode"],
      safetyVerdict: safety,
      lines: [],
      approvedBy: approver,
    };
    executionStore.save(execution);
    incidentStore.setStatus(incidentId, "remediating");
    audit(approver, "execution.approved", execution.id, { incidentId, risk: proposal.fix.risk });
    hub.emit("incident.updated", { incident: incidentStore.get(incidentId)! });
    void this.execute(execution.id);
    return { execution };
  },

  reject(incidentId: string, approver: string, reason?: string): { ok: true } | { error: string } {
    const incident = incidentStore.get(incidentId);
    if (!incident || incident.status !== "awaiting_approval") return { error: "Incident is not awaiting approval" };
    incidentStore.setStatus(incidentId, "rejected");
    audit(approver, "proposal.rejected", incidentId, { reason: reason ?? null });
    hub.emit("incident.updated", { incident: incidentStore.get(incidentId)! });
    return { ok: true };
  },

  async execute(executionId: string): Promise<void> {
    const exec = executionStore.get(executionId);
    if (!exec) return;
    const proposal = proposalStore.forIncident(exec.incidentId);
    if (!proposal) return;

    executionStore.update(executionId, { status: "running", startedAt: new Date().toISOString() });

    const emitLine = (stream: ExecutionLine["stream"], text: string, delayMs: number) =>
      sleep(delayMs).then(() => {
        const line: ExecutionLine = { ts: new Date().toISOString(), stream, text };
        executionStore.appendLine(executionId, line);
        hub.emit("execution.line", { executionId, line });
      });

    try {
      if (exec.mode === "strict") {
        if (!allowlistCheck(proposal.fix.script).ok) {
          throw new Error("strict mode: script contains non-allowlisted statements");
        }
        for (const stmt of proposal.fix.script.split("\n").filter((l) => l.trim())) {
          await emitLine("meta", `$ ${stmt}`, 100);
          const res = await runStrictStatement(stmt);
          res.out.split("\n").filter(Boolean).forEach((l) => void emitLine(res.code === 0 ? "stdout" : "stderr", l, 60));
          if (res.code !== 0) throw new Error(`command exited ${res.code}: ${stmt}`);
        }
      } else {
        for (const sim of buildSimulatedOutput(proposal.fix)) {
          await emitLine(sim.stream, sim.text, Math.min(sim.delayMs, 1200));
        }
      }

      executionStore.update(executionId, {
        status: "succeeded",
        finishedAt: new Date().toISOString(),
      });
      incidentStore.setStatus(exec.incidentId, "resolved");
      world.clearScenarios(); // remediation restores fleet health
      audit("executor", "execution.succeeded", executionId, {});
    } catch (err) {
      const line: ExecutionLine = { ts: new Date().toISOString(), stream: "stderr", text: `✗ ${(err as Error).message}` };
      executionStore.appendLine(executionId, line);
      executionStore.update(executionId, { status: "failed", finishedAt: new Date().toISOString() });
      incidentStore.setStatus(exec.incidentId, "failed");
      audit("executor", "execution.failed", executionId, { error: (err as Error).message });
    }

    const doneExec = executionStore.get(executionId)!;
    hub.emit("execution.done", { execution: doneExec });
    hub.emit("incident.updated", { incident: incidentStore.get(exec.incidentId)! });
  },
};

// Convenience re-exports for routes.
export { world as fleetWorld, newId };
