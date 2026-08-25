/**
 * AgentRunner — the investigation loop.
 *
 * Runs a bounded observe→act loop against any LLMAdapter (Gemini / Groq /
 * Sentinel deterministic brain), executes tool calls, records a full step
 * trace for the dashboard timeline, and converges on a validated Proposal.
 */
import { randomUUID } from "node:crypto";
import type {
  AgentStep,
  Alert,
  EvidenceRef,
  Incident,
  Proposal,
  RetrievalHit,
} from "@sentinel/shared";
import { TOOL_SPECS, executeTool } from "./tools.js";
import type { ChatMessage, CompletionResult, LLMAdapter } from "./llm.js";
import { config } from "../config.js";

const SYSTEM_PROMPT = `You are SENTINEL, an autonomous Site Reliability Engineer embedded in a production operations platform.

You investigate firing alerts with tools, then propose an exact remediation for human approval. You NEVER execute anything yourself.

<methodology>
1. OBSERVE — fetch_logs on the affected service. Read errors/warnings carefully.
2. CORROBORATE — get_metrics to quantify impact (CPU/memory/latency/error-rate).
3. CONSULT — query_runbooks with symptom keywords. Internal post-mortems often contain the root cause pattern.
4. PROPOSE — synthesize evidence into one precise, minimal fix. Prefer the documented runbook procedure verbatim.
</methodology>

<rules>
- Investigate before concluding; never propose without log evidence.
- Propose the smallest safe action that restores service. Include rollback.
- CLI fixes are shell commands (kubectl/redis-cli/psql/cert-manager). Terraform fixes are HCL snippets.
- If evidence is inconclusive, say so honestly with low confidence instead of guessing.
- risk levels: "low" = reversible scale/restart/renew, "medium" = config or storage change, "high" = anything destructive (avoid).
</rules>

<incident-alert>
{{ALERT_JSON}}
</incident-alert>

When your investigation is complete, respond with NO tool calls and exactly one JSON code block:
\`\`\`json
{
  "diagnosis": "one paragraph - what is happening and impact",
  "root_cause": "the underlying technical cause",
  "confidence": 0.0,
  "evidence": [{"kind": "log_line|metric|runbook|incident", "label": "short label", "detail": "the supporting fact"}],
  "fix": {"kind": "cli|terraform", "intent": "one-line description", "script": "exact commands/HCL", "risk": "low|medium|high", "rollback": "how to undo"}
}
\`\`\``;

export interface RunOutcome {
  proposal: Proposal | null;
  steps: AgentStep[];
  error?: string;
}

function parseJsonProposal(text: string): Record<string, unknown> | null {
  const fence = text.match(/```json\s*([\s\S]*?)```/) ?? text.match(/```\s*([\s\S]*?)```/);
  const candidate = fence?.[1] ?? text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
}

export class AgentRunner {
  constructor(private adapter: LLMAdapter) {}

  async investigate(incident: Incident): Promise<RunOutcome> {
    const steps: AgentStep[] = [];
    const startedAt = Date.now();
    const push = (s: Omit<AgentStep, "index" | "at">): AgentStep => {
      const step: AgentStep = { ...s, index: steps.length, at: new Date().toISOString() };
      steps.push(step);
      return step;
    };

    push({
      kind: "thought",
      title: `Investigation opened · brain=${this.adapter.id}@${this.adapter.model}`,
      detail: `Alert \`${incident.alert.name}\` fired on **${incident.alert.service}** (${incident.alert.severity}). Beginning evidence gathering.`,
    });

    const messages: ChatMessage[] = [
      { role: "system", content: SYSTEM_PROMPT.replace("{{ALERT_JSON}}", JSON.stringify(incident.alert, null, 2)) },
      {
        role: "user",
        content: `Investigate this alert and propose a remediation.\nSummary: ${incident.alert.summary}\nDescription: ${incident.alert.description}`,
      },
    ];

    let lastFailure: string | undefined;

    try {
      for (let i = 0; i < config.maxAgentSteps; i++) {
        const turnStart = Date.now();
        const turn: CompletionResult = await this.adapter.complete(messages, TOOL_SPECS);

        if (turn.toolCalls.length > 0) {
          if (turn.text) {
            push({ kind: "thought", title: "Reasoning", detail: turn.text });
          }
          messages.push({ role: "assistant", content: turn.text, toolCalls: turn.toolCalls });

          for (const call of turn.toolCalls) {
            const t0 = Date.now();
            const result = executeTool(call.name, call.args);
            push({
              kind: "tool_call",
              title: `${call.name}(${summarizeArgs(call.args)})`,
              detail: result.render,
              toolName: call.name,
              toolArgs: call.args,
              durationMs: Date.now() - t0,
            });
            messages.push({ role: "tool", toolCallId: call.id, name: call.name, content: result.render.slice(0, 6000) });
          }
          continue;
        }

        // No tool calls → expect final synthesis.
        const parsed = turn.text ? parseJsonProposal(turn.text) : null;
        if (!parsed || typeof parsed !== "object") {
          lastFailure = "Model returned no parsable proposal";
          break;
        }

        const proposal = buildProposal(incident, parsed, this.adapter.model, Date.now() - startedAt);
        if (!proposal) {
          lastFailure = "Proposal failed schema validation";
          break;
        }

        const thoughtText =
          turn.text?.replace(/```json[\s\S]*?```/, "").trim() ||
          "Synthesis complete - see proposal.";
        push({ kind: "proposal", title: `Proposal ready · confidence ${(proposal.confidence * 100).toFixed(0)}%`, detail: thoughtText, durationMs: Date.now() - turnStart });
        return { proposal, steps };
      }

      return {
        proposal: null,
        steps,
        error: lastFailure ?? `Exceeded ${config.maxAgentSteps} agent steps`,
      };
    } catch (err) {
      push({ kind: "error", title: "Agent failure", detail: String((err as Error).message ?? err) });
      return { proposal: null, steps, error: (err as Error).message };
    }
  }
}

function summarizeArgs(args: Record<string, unknown>): string {
  return Object.entries(args)
    .map(([k, v]) => `${k}=${String(v).slice(0, 40)}`)
    .join(", ");
}

/** Validate + normalize a model's JSON blob into a Proposal. */
export function buildProposal(
  incident: Incident,
  raw: Record<string, unknown>,
  reasoningModel: string,
  _elapsedMs: number,
): Proposal | null {
  const fix = raw.fix as Record<string, unknown> | null | undefined;
  if (!fix || typeof fix.script !== "string" || fix.script.length < 3) return null;

  const kind = fix.kind === "terraform" ? "terraform" : "cli";
  const risk = fix.risk === "high" || fix.risk === "medium" ? fix.risk : "low";
  const confidence = Math.max(0, Math.min(1, Number(raw.confidence ?? 0.5)));
  if (!Number.isFinite(confidence)) return null;

  const evidence: EvidenceRef[] = Array.isArray(raw.evidence)
    ? (raw.evidence as Record<string, unknown>[]).slice(0, 8).map((e) => ({
        kind: e.kind === "runbook" || e.kind === "metric" || e.kind === "incident" ? e.kind : "log_line",
        label: String(e.label ?? "evidence").slice(0, 120),
        detail: String(e.detail ?? "").slice(0, 400),
        ref: typeof e.ref === "string" ? e.ref : undefined,
      }))
    : [];

  const runbookRefs = (raw.runbook_refs as { path?: string; section?: string; score?: number }[] | undefined)?.map((r) => ({
    path: String(r.path ?? ""),
    section: String(r.section ?? ""),
    score: Number(r.score ?? 0),
  })) ?? evidence.filter((e) => e.kind === "runbook").map((e) => ({ path: e.ref ?? e.label, section: "", score: 0 }));

  const id = `PRP-${randomUUID().slice(0, 8)}`;
  return {
    id,
    incidentId: incident.id,
    diagnosis: String(raw.diagnosis ?? "See evidence.").slice(0, 2000),
    rootCause: String(raw.root_cause ?? "Undetermined.").slice(0, 2000),
    confidence,
    evidence,
    runbookRefs,
    fix: {
      kind,
      intent: String(fix.intent ?? kind.toUpperCase() + " change").slice(0, 300),
      script: fix.script as string,
      risk,
      rollback: typeof fix.rollback === "string" ? fix.rollback : undefined,
    },
    reasoningModel,
    createdAt: new Date().toISOString(),
  };
}

/** Re-export for tests. */
export type { RetrievalHit };
