import { beforeAll, describe, expect, it } from "vitest";
import "./setup.js";
import { SentinelBrain } from "../agent/sentinel.js";
import { buildProposal } from "../agent/loop.js";
import { SCENARIOS } from "../fleet/scenarios.js";
import { world } from "../fleet/world.js";
import { ragIndex } from "../rag/retriever.js";
import type { Alert, Incident } from "@sentinel/shared";

let incidents: Incident[];

beforeAll(() => {
  ragIndex.reindex();
  incidents = SCENARIOS.map((sc) => ({
    id: `INC-TEST-${sc.id}`,
    status: "investigating",
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    title: `${sc.alertName} · ${sc.service}`,
    alert: {
      id: `ALR-${sc.id}`,
      fingerprint: `${sc.service}::${sc.alertName}`,
      source: "prometheus",
      name: sc.alertName,
      severity: sc.severity,
      service: sc.service,
      summary: sc.summary,
      description: sc.description,
      labels: {},
      annotations: {},
      startsAt: new Date().toISOString(),
    },
  }));
});

describe("Sentinel deterministic brain", () => {
  for (let i = 0; i < SCENARIOS.length; i++) {
    const sc = SCENARIOS[i]!;
    it(`investigates ${sc.id} end-to-end and proposes the documented fix`, async () => {
      world.activateScenario(sc.id);
      const brain = new SentinelBrain();
      const incident = incidents[i]!;

      // Drive the state machine through its full investigation.
      const msgs: Parameters<SentinelBrain["complete"]>[0] = [
        { role: "system", content: `<incident-alert>${JSON.stringify(incident.alert)}</incident-alert>` },
        { role: "user", content: `Investigate. Summary: ${incident.alert.summary}` },
      ];

      let finalText: string | null = null;
      for (let step = 0; step < 6; step++) {
        const res = await brain.complete(msgs);
        if (res.toolCalls.length === 0) {
          finalText = res.text;
          break;
        }
        for (const call of res.toolCalls) {
          const { executeTool } = await import("../agent/tools.js");
          const out = executeTool(call.name, call.args);
          msgs.push({ role: "assistant", content: res.text, toolCalls: [call] });
          msgs.push({ role: "tool", toolCallId: call.id, name: call.name, content: out.render });
        }
      }

      expect(finalText).toBeTruthy();
      const json = JSON.parse(finalText!.replace("PROPOSAL_READY:", ""));
      expect(json.fix.kind).toBe(sc.groundTruth.fixKind);
      expect(json.root_cause.length).toBeGreaterThan(30);
      expect(json.confidence).toBeGreaterThan(0.7);
      // The fix must match the canonical remediation for this fault class.
      expect(json.fix.script).toContain(sc.groundTruth.script.split("\n")[0]!.slice(0, 25));
    }, 20_000);
  }
});

describe("proposal validation", () => {
  it("rejects proposals without a script", () => {
    const p = buildProposal(incidents[0]!, { diagnosis: "x", fix: {} }, "test", 0);
    expect(p).toBeNull();
  });

  it("clamps confidence into [0,1] and normalizes fix kind", () => {
    const p = buildProposal(
      incidents[0]!,
      { confidence: 4.2, fix: { kind: "shell", script: "kubectl get pods", risk: "extreme" } },
      "test",
      0,
    );
    expect(p).not.toBeNull();
    expect(p!.confidence).toBeLessThanOrEqual(1);
    expect(p!.fix.kind).toBe("cli");
    expect(p!.fix.risk).toBe("low"); // unrecognized risk falls back to low
  });
});
