/**
 * HTTP surface.
 *
 *  POST /api/webhooks/alerts   ← Alertmanager-compatible ingestion (the entry point)
 *  GET  /api/incidents         ← feed for the console
 *  ...plus approvals, executions, runbooks, fleet, SSE stream, demo controls.
 */
import express from "express";
import { z } from "zod";
import { randomUUID } from "node:crypto";
import type { Alert, Severity, SystemStatus } from "@sentinel/shared";
import {
  incidentStore,
  stepStore,
  proposalStore,
  executionStore,
} from "../persist/incidents.js";
import { audit } from "../persist/db.js";
import { hub } from "../events/hub.js";
import { world } from "../fleet/world.js";
import { SCENARIOS } from "../fleet/scenarios.js";
import { ragIndex } from "../rag/retriever.js";
import { pipeline } from "../pipeline.js";
import { config, resolveProvider } from "../config.js";

export const api = express.Router();

/* ─────────────────────── validation ─────────────────────── */

const SEV: Severity[] = ["critical", "warning", "info"];

const labelish = z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).transform((r) =>
  Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v)])),
);

/** Accepts both Alertmanager-style payloads and a simple generic shape. */
const webhookSchema = z.object({
  alerts: z.array(z.object({
    status: z.string().optional(),
    labels: labelish.default({}),
    annotations: labelish.default({}),
    startsAt: z.string().optional(),
    endsAt: z.string().optional(),
    generatorURL: z.string().optional(),
    fingerprint: z.string().optional(),
  })).nonempty().optional(),
  // generic single-alert form:
  name: z.string().min(1).optional(),
  alertname: z.string().min(1).optional(),
  service: z.string().min(1).optional(),
  severity: z.string().optional(),
  summary: z.string().optional(),
  description: z.string().optional(),
})
  .refine((b) => (b.alerts?.length ?? 0) > 0 || !!b.name || !!b.alertname, {
    message: "payload must contain an 'alerts' array or a generic 'name'/'alertname' field",
  });

const normalizeSeverity = (s: string | undefined): Severity => {
  const v = (s ?? "").toLowerCase();
  if (v.includes("crit") || v === "page" || v === "sev1" || v === "sev2") return "critical";
  if (v.includes("warn") || v === "ticket") return "warning";
  return SEV.includes(v as Severity) ? (v as Severity) : "warning";
};

function alertsFromPayload(body: unknown): Alert[] {
  const parsed = webhookSchema.parse(body);
  const now = new Date().toISOString();
  if (parsed.alerts?.length) {
    return parsed.alerts.map((a) => {
      const labels = a.labels;
      const name = labels.alertname ?? labels.alert_name ?? "UnnamedAlert";
      const service = labels.service ?? labels.instance?.split("/")[0] ?? "unknown";
      return {
        id: `ALR-${randomUUID().slice(0, 8)}`,
        fingerprint: a.fingerprint || `${service}::${name}`,
        source: "prometheus",
        name,
        severity: normalizeSeverity(labels.severity),
        service,
        instance: labels.instance,
        summary: a.annotations.summary ?? `${name} on ${service}`,
        description: a.annotations.description ?? a.annotations.message ?? "",
        labels,
        annotations: a.annotations,
        startsAt: a.startsAt ?? now,
      };
    });
  }
  // generic form
  const name = parsed.name ?? parsed.alertname!;
  const service = parsed.service ?? "unknown";
  return [{
    id: `ALR-${randomUUID().slice(0, 8)}`,
    fingerprint: `${service}::${name}`,
    source: "manual",
    name,
    severity: normalizeSeverity(parsed.severity),
    service,
    summary: parsed.summary ?? `${name} on ${service}`,
    description: parsed.description ?? "",
    labels: { alertname: name, service },
    annotations: { summary: parsed.summary ?? "", description: parsed.description ?? "" },
    startsAt: now,
  }];
}

/* ─────────────────────── webhook ─────────────────────── */

api.post("/webhooks/alerts", (req, res) => {
  let alerts: Alert[];
  try {
    alerts = alertsFromPayload(req.body);
  } catch (err) {
    return res.status(400).json({ error: "Invalid alert payload", details: (err as z.ZodError).flatten?.() ?? String(err) });
  }

  const results = alerts.map((a) => pipeline.ingest(a));
  audit("monitoring", "webhook.received", req.path, { count: results.length });
  res.status(results.some((r) => r.duplicate) ? 200 : 202).json({
    received: results.length,
    duplicates: results.filter((r) => r.duplicate).length,
    incidents: results.map((r) => ({ id: r.incident.id, status: r.incident.status, duplicate: r.duplicate })),
  });
});

/* ─────────────────────── incidents ─────────────────────── */

api.get("/incidents", (req, res) => {
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const list = status ? incidentStore.listByStatus([status as never]) : incidentStore.list(200);
  res.json({ incidents: list });
});

api.get("/incidents/:id", (req, res) => {
  const incident = incidentStore.get(req.params.id);
  if (!incident) return res.status(404).json({ error: "Incident not found" });
  res.json({
    incident,
    steps: stepStore.listFor(incident.id),
    proposal: proposalStore.forIncident(incident.id),
    execution: executionStore.forIncident(incident.id),
  });
});

api.post("/incidents/:id/approve", (req, res) => {
  const approver = String(req.body?.approver ?? "on-call").slice(0, 60);
  const result = pipeline.approve(req.params.id, approver);
  if ("error" in result) return res.status(409).json(result);
  res.json(result);
});

api.post("/incidents/:id/reject", (req, res) => {
  const approver = String(req.body?.approver ?? "on-call").slice(0, 60);
  const reason = typeof req.body?.reason === "string" ? req.body.reason.slice(0, 500) : undefined;
  const result = pipeline.reject(req.params.id, approver, reason);
  if ("error" in result) return res.status(409).json(result);
  res.json(result);
});

/* ─────────────────────── executions ─────────────────────── */

api.get("/executions/:id", (req, res) => {
  const exec = executionStore.get(req.params.id);
  if (!exec) return res.status(404).json({ error: "Execution not found" });
  res.json(exec);
});

api.get("/executions", (_req, res) => {
  res.json({ executions: executionStore.list(100) });
});

/* ─────────────────────── knowledge base ─────────────────────── */

api.get("/runbooks", (_req, res) => {
  const stats = ragIndex.stats;
  res.json({ docs: stats.docs, chunks: stats.chunks });
});

api.post("/admin/reindex", (_req, res) => {
  const stats = ragIndex.reindex();
  audit("admin", "rag.reindex", "corpus", stats);
  res.json(stats);
});

api.post("/rag/query", (req, res) => {
  const q = String(req.body?.query ?? "").slice(0, 500);
  const k = Math.min(Number(req.body?.k ?? 5) || 5, 20);
  if (!q) return res.status(400).json({ error: "query required" });
  res.json({ hits: ragIndex.query(q, k) });
});

/* ─────────────────────── fleet & system ─────────────────────── */

api.get("/fleet", (_req, res) => {
  res.json({ services: world.getHealth(), activeScenarios: world.active });
});

api.get("/system/status", (_req, res) => {
  const provider = resolveProvider();
  const status: SystemStatus = {
    uptimeSec: Math.round(process.uptime()),
    version: config.version,
    llmProvider: `${provider.label} (${provider.model})`,
    corpusDocs: ragIndex.stats.docs.length,
    corpusChunks: ragIndex.stats.chunks,
    incidentsOpen: incidentStore.listByStatus(["investigating", "awaiting_approval"]).length,
    executionsTotal: executionStore.list(1000).length,
  };
  res.json(status);
});

api.get("/scenarios", (_req, res) => {
  res.json({
    scenarios: SCENARIOS.map((s) => ({
      id: s.id,
      alertName: s.alertName,
      severity: s.severity,
      service: s.service,
      summary: s.summary,
      active: world.active.includes(s.id),
    })),
  });
});

/** Demo control: inject a fault scenario into the simulated fleet. */
api.post("/demo/fire/:scenarioId", (req, res) => {
  const sc = SCENARIOS.find((s) => s.id === req.params.scenarioId);
  if (!sc) return res.status(404).json({ error: `Unknown scenario ${req.params.scenarioId}` });
  world.activateScenario(sc.id); // ticks immediately inject error signatures into logs

  const alert: Alert = {
    id: `ALR-${randomUUID().slice(0, 8)}`,
    fingerprint: `${sc.service}::${sc.alertName}::${Date.now()}`,
    source: "prometheus",
    name: sc.alertName,
    severity: sc.severity,
    service: sc.service,
    instance: `${sc.service}-7d9f4`,
    summary: sc.summary,
    description: sc.description,
    labels: { alertname: sc.alertName, service: sc.service, severity: sc.severity, namespace: "prod" },
    annotations: { summary: sc.summary, description: sc.description },
    startsAt: new Date().toISOString(),
  };
  const result = pipeline.ingest(alert);
  res.status(202).json({ ok: true, incidentId: result.incident.id, duplicate: result.duplicate });
});

api.post("/demo/reset-fleet", (_req, res) => {
  world.clearScenarios();
  res.json({ ok: true });
});

/* ─────────────────────── SSE stream ─────────────────────── */

api.get("/stream", (req, res) => {
  hub.addClient(res as unknown as Parameters<typeof hub.addClient>[0]);
  req.on("close", () => {/* cleanup handled in hub */});
});
