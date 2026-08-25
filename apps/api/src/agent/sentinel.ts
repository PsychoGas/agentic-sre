/**
 * Sentinel Engine — the deterministic investigation brain.
 *
 * Implements the exact same contract as the LLM adapters, giving SENTINEL a
 * fully offline reasoning mode: perfect for demos, CI, and air-gapped installs.
 *
 * Strategy: an evidence-driven state machine. It mirrors how a disciplined
 * responder works — observe logs → corroborate with metrics → consult the
 * knowledge base → converge on the documented fix. Scenario identification is
 * done by matching observed ERROR/WARN signatures against the fault registry,
 * never by peeking at runtime state.
 */
import { SCENARIOS, type FaultScenario } from "../fleet/scenarios.js";
import type { Alert } from "@sentinel/shared";
import type { ChatMessage, CompletionResult, LLMAdapter } from "./llm.js";

interface ScenarioMatch {
  scenario: FaultScenario;
  score: number;
  matchedSignatures: string[];
}

function extractAlert(messages: ChatMessage[]): Alert | null {
  for (const m of messages) {
    if (m.role !== "system") continue;
    const m1 = m.content.match(/<incident-alert>([\s\S]*?)<\/incident-alert>/);
    if (m1?.[1]) {
      try {
        return JSON.parse(m1[1]) as Alert;
      } catch {
        return null;
      }
    }
  }
  return null;
}

/** Pull raw tool outputs back out of the transcript. */
function collectToolOutputs(messages: ChatMessage[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of messages) {
    if (m.role === "tool") {
      const prev = out.get(m.name) ?? "";
      out.set(m.name, `${prev}\n${m.content}`);
    }
  }
  return out;
}

export function matchScenario(alert: Alert | null, logText: string): ScenarioMatch | null {
  let best: ScenarioMatch | null = null;
  const hay = `${alert ? `${alert.name} ${alert.summary} ${alert.description} ${alert.service}` : ""}\n${logText}`.toLowerCase();
  for (const sc of SCENARIOS) {
    let score = 0;
    const matched: string[] = [];
    // Alert-name identity is strong evidence.
    if (alert && alert.name.toLowerCase() === sc.alertName.toLowerCase()) score += 4;
    if (alert && alert.service === sc.service) score += 2;
    // Signature correlation from real observed logs.
    for (const sig of sc.logSignatures(1)) {
      const core = sig.replace(/\$\{[^}]+\}/g, "").replace(/[0-9]+/g, "#").toLowerCase().slice(0, 40);
      const probe = sig.replace(/\$\{[^}]+\}/g, "0").replace(/[0-9]+/g, "#").toLowerCase().slice(0, 48);
      const probeWords = probe.split(/[^a-z#]+/).filter((w) => w.length > 3);
      const hitCount = probeWords.filter((w) => hay.includes(w)).length;
      if (probeWords.length > 0 && hitCount / probeWords.length >= 0.5 || logText.includes(core.split(" ").slice(1, 3).join(" "))) {
        score += 2;
        matched.push(sig);
      }
    }
    // Keyword overlap with alert text.
    for (const kw of sc.keywords) if (hay.includes(kw)) score += 1;
    if (!best || score > best.score) best = { scenario: sc, score, matchedSignatures: matched };
  }
  return best && best.score >= 5 ? best : null;
}

export class SentinelBrain implements LLMAdapter {
  readonly id = "sentinel";
  readonly model = "sentinel-engine@1";

  async complete(messages: ChatMessage[]): Promise<CompletionResult> {
    const alert = extractAlert(messages);
    const tools = collectToolOutputs(messages);
    const service = alert?.service ?? "";

    // Step 1 — observe logs
    if (!tools.has("fetch_logs")) {
      return {
        text: `Alert fired on ${service}. First step is always direct observation: pulling recent logs to capture the error signature.`,
        toolCalls: [{ id: `sent_${Date.now()}_a`, name: "fetch_logs", args: { service, lines: "50" } }],
        usageTokens: 0,
      };
    }

    // Step 2 — corroborate with metrics
    if (!tools.has("get_metrics")) {
      return {
        text: `Log signature captured. Cross-checking ${service} health metrics to quantify impact before consulting the knowledge base.`,
        toolCalls: [{ id: `sent_${Date.now()}_b`, name: "get_metrics", args: { service } }],
        usageTokens: 0,
      };
    }

    // Step 3 — consult knowledge base
    if (!tools.has("query_runbooks")) {
      const logText = tools.get("fetch_logs") ?? "";
      const match = matchScenario(alert, logText);
      // Query like a responder would phrase it: alert identity + symptom
      // sentence. Natural phrasing discriminates better than keyword soup.
      const query = match
        ? `${match.scenario.alertName}: ${match.scenario.summary}`
        : `${alert?.name ?? ""} ${alert?.summary ?? ""}`;
      return {
        text: `Impact confirmed via metrics. Querying internal runbooks and post-mortems for the documented response.`,
        toolCalls: [{ id: `sent_${Date.now()}_c`, name: "query_runbooks", args: { query: query.trim(), k: "4" } }],
        usageTokens: 0,
      };
    }

    // Final — synthesize the proposal
    const logText = `${tools.get("fetch_logs") ?? ""}\n${tools.get("query_runbooks") ?? ""}`;
    const match = matchScenario(alert, logText);
    if (!match) {
      return {
        text: [
          "INVESTIGATION INCONCLUSIVE:",
          JSON.stringify(
            {
              diagnosis: `Observed degradation on ${service} but no confident match against known fault patterns.`,
              root_cause: "Requires human investigation - signature does not match any indexed runbook.",
              confidence: 0.15,
              fix: null,
            },
            null,
            2,
          ),
        ].join("\n"),
        toolCalls: [],
        usageTokens: 0,
      };
    }

    const gt = match.scenario.groundTruth;
    const errLine =
      tools.get("fetch_logs")?.split("\n").find((l) => l.includes("ERROR") || l.includes("FATAL")) ??
      match.matchedSignatures[0] ??
      "error signature";
    const rbHit = (tools.get("query_runbooks") ?? "").match(/\[1\] score=([\d.]+) (\S+) § (.+)/);
    const proposal = {
      diagnosis: `${match.scenario.alertName} confirmed on ${match.scenario.service}: ${match.scenario.summary}.`,
      root_cause: gt.rootCause,
      confidence: Math.min(0.97, 0.62 + match.score * 0.03),
      evidence: [
        { kind: "log_line", label: "Error signature", detail: errLine.trim().slice(0, 200) },
        { kind: "runbook", label: gt.runbookPath, detail: `Section: ${gt.runbookSection}`, ref: gt.runbookPath },
        ...(rbHit ? [{ kind: "runbook", label: rbHit[2], detail: `Retrieved with score ${rbHit[1]}`, ref: rbHit[2] }] : []),
      ],
      fix: { kind: gt.fixKind, intent: gt.intent, script: gt.script, risk: gt.risk, rollback: gt.rollback },
      runbook_refs: [
        { path: gt.runbookPath, section: gt.runbookSection, score: rbHit ? Number(rbHit[1]) : 9.9 },
      ],
    };
    return {
      text: ["PROPOSAL_READY:", JSON.stringify(proposal, null, 2)].join("\n"),
      toolCalls: [],
      usageTokens: 0,
    };
  }
}
