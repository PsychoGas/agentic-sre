/** Incident-centric persistence: incidents, steps, proposals, executions. */
import type {
  AgentStep,
  Alert,
  Execution,
  ExecutionLine,
  Incident,
  IncidentStatus,
  Proposal,
  SafetyReport,
} from "@sentinel/shared";
import { db } from "./db.js";

const rowToAlert = (json: string): Alert => JSON.parse(json) as Alert;

function rowToIncident(r: Record<string, unknown>): Incident {
  return {
    id: r.id as string,
    status: r.status as IncidentStatus,
    title: r.title as string,
    createdAt: r.created_at as string,
    updatedAt: r.updated_at as string,
    resolvedAt: (r.resolved_at as string | null) ?? undefined,
    alert: rowToAlert(r.alert_json as string),
  };
}

export const incidentStore = {
  insert(inc: Incident): void {
    db.prepare(
      "INSERT INTO incidents (id, fingerprint, status, title, created_at, updated_at, resolved_at, alert_json) VALUES (?,?,?,?,?,?,?,?)",
    ).run(inc.id, inc.alert.fingerprint, inc.status, inc.title, inc.createdAt, inc.updatedAt, inc.resolvedAt ?? null, JSON.stringify(inc.alert));
  },

  get(id: string): Incident | null {
    const r = db.prepare("SELECT * FROM incidents WHERE id=?").get(id) as Record<string, unknown> | undefined;
    return r ? rowToIncident(r) : null;
  },

  /** Open duplicate guard — same fingerprint while still active. */
  findActiveByFingerprint(fp: string): Incident | null {
    const r = db
      .prepare("SELECT * FROM incidents WHERE fingerprint=? AND status IN ('investigating','awaiting_approval','remediating') ORDER BY created_at DESC LIMIT 1")
      .get(fp) as Record<string, unknown> | undefined;
    return r ? rowToIncident(r) : null;
  },

  list(limit = 100): Incident[] {
    const rows = db.prepare("SELECT * FROM incidents ORDER BY created_at DESC LIMIT ?").all(limit) as Record<string, unknown>[];
    return rows.map(rowToIncident);
  },

  listByStatus(statuses: IncidentStatus[]): Incident[] {
    const qs = statuses.map(() => "?").join(",");
    const rows = db.prepare(`SELECT * FROM incidents WHERE status IN (${qs}) ORDER BY created_at DESC`).all(...statuses) as Record<string, unknown>[];
    return rows.map(rowToIncident);
  },

  setStatus(id: string, status: IncidentStatus): void {
    db.prepare("UPDATE incidents SET status=?, updated_at=?, resolved_at=? WHERE id=?").run(
      status,
      new Date().toISOString(),
      status === "resolved" || status === "rejected" || status === "failed" ? new Date().toISOString() : null,
      id,
    );
  },
};

export const stepStore = {
  add(incidentId: string, step: AgentStep): number {
    // Monotonic per-incident index so retries/failovers stay chronological.
    const row = db
      .prepare("SELECT COALESCE(MAX(idx), -1) + 1 AS next FROM agent_steps WHERE incident_id=?")
      .get(incidentId) as { next: number };
    const idx = row.next;
    db.prepare(
      "INSERT INTO agent_steps (incident_id, idx, kind, title, detail, tool_name, tool_args_json, duration_ms, at) VALUES (?,?,?,?,?,?,?,?,?)",
    ).run(incidentId, idx, step.kind, step.title, step.detail, step.toolName ?? null, step.toolArgs ? JSON.stringify(step.toolArgs) : null, step.durationMs ?? null, step.at);
    return idx;
  },

  listFor(incidentId: string): AgentStep[] {
    const rows = db.prepare("SELECT * FROM agent_steps WHERE incident_id=? ORDER BY idx ASC").all(incidentId) as Record<string, unknown>[];
    return rows.map((r) => ({
      index: r.idx as number,
      kind: r.kind as AgentStep["kind"],
      title: r.title as string,
      detail: r.detail as string,
      toolName: (r.tool_name as string | null) ?? undefined,
      toolArgs: r.tool_args_json ? (JSON.parse(r.tool_args_json as string) as Record<string, unknown>) : undefined,
      durationMs: (r.duration_ms as number | null) ?? undefined,
      at: r.at as string,
    }));
  },
};

export const proposalStore = {
  save(p: Proposal): void {
    db.prepare("INSERT INTO proposals (id, incident_id, payload_json, created_at) VALUES (?,?,?,?)").run(p.id, p.incidentId, JSON.stringify(p), p.createdAt);
  },
  forIncident(incidentId: string): Proposal | null {
    const r = db.prepare("SELECT payload_json FROM proposals WHERE incident_id=? ORDER BY created_at DESC LIMIT 1").get(incidentId) as { payload_json: string } | undefined;
    return r ? (JSON.parse(r.payload_json) as Proposal) : null;
  },
};

export const executionStore = {
  save(e: Execution): void {
    db.prepare(
      "INSERT OR REPLACE INTO executions (id, incident_id, proposal_id, status, mode, safety_json, lines_json, started_at, finished_at, approved_by) VALUES (?,?,?,?,?,?,?,?,?,?)",
    ).run(e.id, e.incidentId, e.proposalId, e.status, e.mode, JSON.stringify(e.safetyVerdict), JSON.stringify(e.lines), e.startedAt ?? null, e.finishedAt ?? null, e.approvedBy);
  },

  update(id: string, patch: Partial<Pick<Execution, "status" | "lines" | "startedAt" | "finishedAt">>): void {
    const cur = executionStore.get(id);
    if (!cur) return;
    executionStore.save({ ...cur, ...patch });
  },

  appendLine(id: string, line: ExecutionLine): void {
    const cur = executionStore.get(id);
    if (!cur) return;
    cur.lines.push(line);
    db.prepare("UPDATE executions SET lines_json=? WHERE id=?").run(JSON.stringify(cur.lines), id);
  },

  get(id: string): Execution | null {
    const r = db.prepare("SELECT * FROM executions WHERE id=?").get(id) as Record<string, unknown> | undefined;
    if (!r) return null;
    return {
      id: r.id as string,
      incidentId: r.incident_id as string,
      proposalId: r.proposal_id as string,
      status: r.status as Execution["status"],
      mode: r.mode as Execution["mode"],
      safetyVerdict: JSON.parse(r.safety_json as string) as SafetyReport,
      lines: JSON.parse(r.lines_json as string) as ExecutionLine[],
      startedAt: (r.started_at as string | null) ?? undefined,
      finishedAt: (r.finished_at as string | null) ?? undefined,
      approvedBy: r.approved_by as string,
    };
  },

  list(limit = 100): Execution[] {
    const rows = db.prepare("SELECT id FROM executions ORDER BY rowid DESC LIMIT ?").all(limit) as { id: string }[];
    return rows.map((r) => executionStore.get(r.id)!).filter(Boolean);
  },

  forIncident(incidentId: string): Execution | null {
    const r = db.prepare("SELECT id FROM executions WHERE incident_id=? ORDER BY rowid DESC LIMIT 1").get(incidentId) as { id: string } | undefined;
    return r ? executionStore.get(r.id) : null;
  },
};
