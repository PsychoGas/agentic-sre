/**
 * SENTINEL · Shared domain contracts
 * -----------------------------------
 * Single source of truth for the wire protocol between the API,
 * the agent runtime and the operations console.
 */

/* ───────────────────────── Alerts ───────────────────────── */

export const SEVERITIES = ["critical", "warning", "info"] as const;
export type Severity = (typeof SEVERITIES)[number];

export const ALERT_SOURCES = ["prometheus", "datadog", "cloudwatch", "manual"] as const;
export type AlertSource = (typeof ALERT_SOURCES)[number];

/** Normalized alert, produced from Alertmanager-style webhooks or manual injection. */
export interface Alert {
  id: string;
  fingerprint: string;
  source: AlertSource;
  name: string;            // e.g. HighCPUUsage
  severity: Severity;
  service: string;         // e.g. payments-db
  instance?: string;
  summary: string;
  description: string;
  labels: Record<string, string>;
  annotations: Record<string, string>;
  startsAt: string;        // ISO timestamp
}

export interface RawAlertPayload {
  alerts?: unknown[];
  alert?: unknown;
  [k: string]: unknown;
}

/* ───────────────────────── Incidents ───────────────────────── */

export type IncidentStatus =
  | "investigating"     // agent actively working
  | "awaiting_approval" // proposal ready, human decision pending
  | "remediating"       // approved, executor running
  | "resolved"          // fix executed successfully
  | "rejected"          // human rejected proposal
  | "failed";           // agent could not propose / execution failed

export interface Incident {
  id: string;              // INC-XXXX
  alert: Alert;
  status: IncidentStatus;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
  title: string;
}

/* ─────────────────────── Agent trace ─────────────────────── */

export type AgentStepKind =
  | "thought"
  | "tool_call"
  | "tool_result"
  | "observation"
  | "proposal"
  | "error";

export interface AgentStep {
  index: number;
  kind: AgentStepKind;
  /** Short headline shown in the timeline. */
  title: string;
  /** Full detail body (markdown-safe). */
  detail: string;
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  durationMs?: number;
  at: string;
}

export interface EvidenceRef {
  kind: "log_line" | "metric" | "runbook" | "incident";
  label: string;
  detail: string;
  score?: number;
  ref?: string;
}

/* ──────────────────────── Proposal ──────────────────────── */

export type FixKind = "cli" | "terraform";

export interface ProposedFix {
  kind: FixKind;
  /** Human-readable one-liner of intent. */
  intent: string;
  /** Exact script proposed to the human approver. */
  script: string;
  /** Estimated blast radius. */
  risk: "low" | "medium" | "high";
  rollback?: string;
}

export interface Proposal {
  id: string;
  incidentId: string;
  diagnosis: string;
  rootCause: string;
  confidence: number;         // 0..1
  evidence: EvidenceRef[];
  runbookRefs: { path: string; section: string; score: number }[];
  fix: ProposedFix;
  /** Static safety analysis of fix.script — computed before the human decides. */
  safety?: SafetyReport;
  reasoningModel: string;     // "sentinel-engine@1" | "gpt-4o" | "claude-…"
  createdAt: string;
}

/* ──────────────────────── Execution ─────────────────────── */

export type ExecutionStatus = "queued" | "running" | "succeeded" | "failed" | "blocked";

export interface ExecutionLine {
  ts: string;
  stream: "stdout" | "stderr" | "meta";
  text: string;
}

export interface Execution {
  id: string;                 // EXE-XXXX
  incidentId: string;
  proposalId: string;
  status: ExecutionStatus;
  mode: "simulate" | "strict";
  safetyVerdict: SafetyReport;
  lines: ExecutionLine[];
  startedAt?: string;
  finishedAt?: string;
  approvedBy: string;
}

/* ───────────────────── Safety analysis ──────────────────── */

export interface SafetyReport {
  verdict: "allow" | "block";
  blockedReasons: string[];
  warnings: string[];
  matchedRules: string[];
}

/* ─────────────────────── Runbooks/RAG ───────────────────── */

export interface RunbookChunk {
  id: string;
  docPath: string;
  docTitle: string;
  heading: string;
  text: string;
  tokens: number;
}

export interface RetrievalHit {
  chunkId: string;
  docPath: string;
  docTitle: string;
  heading: string;
  snippet: string;
  score: number;
}

export interface RunbookDoc {
  path: string;
  title: string;
  chunks: number;
  updatedAt: string;
}

/* ────────────────────────── Fleet ───────────────────────── */

export interface ServiceHealth {
  service: string;
  role: string;
  cpu: number;        // %
  memory: number;     // %
  p99LatencyMs: number;
  errorRate: number;  // 0..1
  replicas: number;
  healthy: boolean;
}

/* ────────────────────────── Events ──────────────────────── */

export type ServerEventName =
  | "incident.created"
  | "incident.updated"
  | "agent.step"
  | "proposal.ready"
  | "execution.line"
  | "execution.done"
  | "fleet.tick"
  | "hello";

export interface ServerEvent<T = unknown> {
  event: ServerEventName;
  data: T;
  ts: string;
}

/** Discriminated union — lets clients switch on `event` with full narrowing. */
export type SentinelEvent =
  | { event: "incident.created"; data: IncidentCreatedEvent; ts: string }
  | { event: "incident.updated"; data: IncidentUpdatedEvent; ts: string }
  | { event: "agent.step"; data: AgentStepEvent; ts: string }
  | { event: "proposal.ready"; data: ProposalReadyEvent; ts: string }
  | { event: "execution.line"; data: ExecutionLineEvent; ts: string }
  | { event: "execution.done"; data: ExecutionDoneEvent; ts: string }
  | { event: "fleet.tick"; data: FleetTickEvent; ts: string }
  | { event: "hello"; data: Record<string, never>; ts: string };

export interface IncidentCreatedEvent { incident: Incident }
export interface IncidentUpdatedEvent { incident: Incident }
export interface AgentStepEvent { incidentId: string; step: AgentStep }
export interface ProposalReadyEvent { incidentId: string; proposal: Proposal }
export interface ExecutionLineEvent { executionId: string; line: ExecutionLine }
export interface ExecutionDoneEvent { execution: Execution }
export interface FleetTickEvent { services: ServiceHealth[] }

/* ─────────────────────── API envelopes ──────────────────── */

export interface ApiError { error: string; details?: unknown }

export interface SystemStatus {
  uptimeSec: number;
  version: string;
  llmProvider: string;
  corpusDocs: number;
  corpusChunks: number;
  incidentsOpen: number;
  executionsTotal: number;
}
