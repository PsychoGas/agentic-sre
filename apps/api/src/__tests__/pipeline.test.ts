import { beforeAll, afterAll, describe, expect, it } from "vitest";
import "./setup.js";
import request from "supertest";
import type express from "express";
import { ragIndex } from "../rag/retriever.js";
import { world } from "../fleet/world.js";

let app: express.Express;

beforeAll(async () => {
  ragIndex.reindex();
  const { createApp } = await import("../app.js");
  app = createApp();
});

afterAll(() => {
  world.stop();
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitForStatus(
  id: string,
  statuses: string[],
  timeoutMs = 15_000,
): Promise<any> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const body = await getIncident(id);
    if (statuses.includes(body.incident.status)) return body;
    await sleep(250);
  }
  throw new Error(`incident ${id} never reached ${statuses.join("|")}`);
}

async function getIncident(id: string): Promise<any> {
  const res = await request(app).get(`/api/incidents/${id}`);
  if (res.status !== 200) throw new Error(`GET incident ${id} -> ${res.status}`);
  return res.body;
}

describe("alert ingestion webhook", () => {
  it("rejects malformed payloads with 400", async () => {
    await request(app).post("/api/webhooks/alerts").send({}).expect(400);
    await request(app).post("/api/webhooks/alerts").send({ alerts: "nope" }).expect(400);
    await request(app).post("/api/webhooks/alerts").send({ name: "" }).expect(400);
  });

  it("accepts Alertmanager-shaped payloads and opens an investigation", async () => {
    world.activateScenario("HIGH_CPU");
    const res = await request(app)
      .post("/api/webhooks/alerts")
      .send({
        alerts: [
          {
            status: "firing",
            labels: {
              alertname: "HighCPUUsage",
              service: "api-gateway",
              severity: "warning",
              instance: "api-gateway-7d9f4:8080",
              namespace: "prod",
            },
            annotations: {
              summary: "CPU usage above 90% for 10 minutes",
              description: "SLO at risk.",
            },
            startsAt: new Date().toISOString(),
          },
        ],
      })
      .expect(202);
    expect(res.body.received).toBe(1);
    expect(res.body.incidents[0].status).toBe("investigating");
  });

  it("accepts generic single-alert payloads and maps severity", async () => {
    const res = await request(app)
      .post("/api/webhooks/alerts")
      .send({ name: "TestAlert", service: "auth-service", severity: "page" })
      .expect(202);
    const detail = await getIncident(res.body.incidents[0].id);
    expect(detail.incident.alert.severity).toBe("critical");
    expect(detail.incident.alert.source).toBe("manual");
  });

  it("deduplicates an open incident sharing the same fingerprint", async () => {
    world.activateScenario("CACHE_THRASH");
    const payload = {
      alerts: [
        {
          labels: { alertname: "CacheHitRateCollapse", service: "cache-redis", severity: "warning" },
          annotations: { summary: "hit ratio collapsed" },
        },
      ],
    };
    const first = await request(app).post("/api/webhooks/alerts").send(payload).expect(202);
    const second = await request(app).post("/api/webhooks/alerts").send(payload).expect(200);
    expect(first.body.duplicates).toBe(0);
    expect(second.body.duplicates).toBe(1);
    expect(second.body.incidents[0].id).toBe(first.body.incidents[0].id);
  });
});

describe("investigation -> approval -> execution lifecycle", () => {
  it("runs the whole loop to resolution", async () => {
    world.activateScenario("OOM_KILL_LOOP");
    const res = await request(app)
      .post("/api/webhooks/alerts")
      .send({
        alerts: [
          {
            labels: { alertname: "PodOOMKillLoop", service: "worker-queue", severity: "critical" },
            annotations: { summary: "pods OOMKilled repeatedly", description: "crash loop." },
          },
        ],
      })
      .expect(202);
    const id = res.body.incidents[0].id;

    // Investigation must converge on a proposal.
    const proposed = await waitForStatus(id, ["awaiting_approval", "failed"]);
    expect(proposed.incident.status).toBe("awaiting_approval");
    expect(proposed.proposal.fix.kind).toBe("cli");
    expect(proposed.proposal.confidence).toBeGreaterThan(0.7);
    expect(proposed.steps.length).toBeGreaterThanOrEqual(5);

    // Approving twice must conflict.
    const approve = await request(app)
      .post(`/api/incidents/${id}/approve`)
      .send({ approver: "dana.k" });
    expect(approve.status).toBe(200);

    const again = await request(app)
      .post(`/api/incidents/${id}/approve`)
      .send({ approver: "dana.k" });
    expect([409]).toContain(again.status);

    // Execution streams lines and resolves the incident.
    let execId = approve.body.execution.id as string;
    const t0 = Date.now();
    while (Date.now() - t0 < 20_000) {
      const execRes = await request(app).get(`/api/executions/${execId}`);
      if (execRes.body.status === "succeeded") break;
      if (execRes.body.status === "failed") throw new Error(`execution failed: ${JSON.stringify(execRes.body.lines.slice(-3))}`);
      await sleep(300);
    }
    const finalExec = await request(app).get(`/api/executions/${execId}`);
    expect(finalExec.body.status).toBe("succeeded");
    expect(finalExec.body.lines.length).toBeGreaterThan(4);

    const done = await getIncident(id);
    expect(done.incident.status).toBe("resolved");
  }, 45_000);

  it("supports rejection of a proposal", async () => {
    world.activateScenario("CERT_EXPIRY");
    const res = await request(app)
      .post("/api/webhooks/alerts")
      .send({
        alerts: [
          {
            labels: { alertname: "TLSCertificateExpiring", service: "api-gateway", severity: "warning" },
            annotations: { summary: "cert expiring soon" },
          },
        ],
      })
      .expect(202);
    const id = res.body.incidents[0].id;
    const proposed = await waitForStatus(id, ["awaiting_approval"]);
    expect(proposed.proposal.fix.script).toContain("cert-manager renew");

    await request(app)
      .post(`/api/incidents/${id}/reject`)
      .send({ approver: "ravi.p", reason: "maintenance window first" })
      .expect(200);
    const done = await getIncident(id);
    expect(done.incident.status).toBe("rejected");
  }, 30_000);
});

describe("system surface", () => {
  it("exposes fleet, runbooks and status endpoints", async () => {
    const fleet = await request(app).get("/api/fleet").expect(200);
    expect(fleet.body.services.length).toBe(8);

    const rb = await request(app).get("/api/runbooks").expect(200);
    expect(rb.body.docs.length).toBeGreaterThanOrEqual(11);
    expect(rb.body.chunks).toBeGreaterThan(30);

    const st = await request(app).get("/api/system/status").expect(200);
    expect(st.body.llmProvider).toMatch(/sentinel/i);
    expect(st.body.corpusChunks).toBeGreaterThan(30);
  });

  it("rag query endpoint returns scored hits", async () => {
    const res = await request(app).post("/api/rag/query").send({ query: "redis evictions maxmemory", k: 3 }).expect(200);
    expect(res.body.hits.length).toBeGreaterThan(0);
    expect(res.body.hits[0].score).toBeGreaterThan(0);
  });
});
