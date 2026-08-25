/**
 * Agent tool definitions — the observable surface the LLM (or the Sentinel
 * Engine) may act through during an investigation.
 *
 * Wire-format agnostic: `TOOL_SPECS` uses JSON-Schema parameter descriptions
 * that translate 1:1 to both Anthropic `input_schema` and OpenAI `function`
 * parameters.
 */
import { world } from "../fleet/world.js";
import { ragIndex } from "../rag/retriever.js";
import type { ServiceHealth } from "@sentinel/shared";

export interface ToolSpec {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, { type: string; description: string }>;
    required?: string[];
    additionalProperties: false;
  };
}

export interface ToolResult {
  ok: boolean;
  /** Human/LLM-readable rendering of the result. */
  render: string;
  data?: unknown;
}

export const TOOL_SPECS: ToolSpec[] = [
  {
    name: "fetch_logs",
    description:
      "Fetch the most recent log lines from a fleet service. Use this FIRST to see the error signature. Supports grep filtering.",
    parameters: {
      type: "object",
      properties: {
        service: { type: "string", description: "Service name, e.g. payments-db" },
        lines: { type: "string", description: "How many recent lines (max 200, default 50)" },
        grep: { type: "string", description: "Optional regex filter applied to each line" },
      },
      required: ["service"],
      additionalProperties: false,
    },
  },
  {
    name: "get_metrics",
    description:
      "Get current health metrics (CPU, memory %, p99 latency, error rate, replicas) for one service or the whole fleet.",
    parameters: {
      type: "object",
      properties: {
        service: { type: "string", description: "Service name, or omit / pass 'all' for the full fleet snapshot" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "query_runbooks",
    description:
      "Semantic search over internal runbooks and post-mortems (RAG). Returns ranked excerpts. Query with symptom keywords.",
    parameters: {
      type: "object",
      properties: {
        query: { type: "string", description: "Natural-language symptom or fault description" },
        k: { type: "string", description: "Max results (default 4)" },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "list_services",
    description: "List all services in the fleet with one-line health status. Useful to check blast radius.",
    parameters: { type: "object", properties: {}, additionalProperties: false },
  },
];

/* ───────────────────────── Executors ───────────────────────── */

function fmtHealth(h: ServiceHealth): string {
  return `${h.service.padEnd(16)} cpu=${String(h.cpu).padStart(5)}% mem=${String(h.memory).padStart(5)}% p99=${String(h.p99LatencyMs).padStart(5)}ms err=${(h.errorRate * 100).toFixed(1)}% replicas=${h.replicas} ${h.healthy ? "OK" : "**UNHEALTHY**"}`;
}

export function executeTool(name: string, args: Record<string, unknown>): ToolResult {
  try {
    switch (name) {
      case "fetch_logs": {
        const service = String(args.service ?? "");
        if (!world.serviceExists(service)) {
          return { ok: false, render: `Unknown service "${service}". Known: ${["api-gateway","auth-service","payments-db","orders-service","cache-redis","worker-queue","notify-worker","search-indexer"].join(", ")}` };
        }
        const lines = Math.min(Number(args.lines ?? 50) || 50, 200);
        const grep = typeof args.grep === "string" && args.grep ? args.grep : undefined;
        const logs = world.getLogs(service, lines, grep);
        return {
          ok: true,
          render: [`Last ${logs.length} lines from ${service}${grep ? ` (grep: ${grep})` : ""}:`, ...logs.map((l) => l.raw)].join("\n"),
          data: logs,
        };
      }
      case "get_metrics": {
        const s = String(args.service ?? "all");
        if (s === "all") {
          const all = world.getHealth();
          return { ok: true, render: ["Fleet health:", ...all.map(fmtHealth)].join("\n"), data: all };
        }
        if (!world.serviceExists(s)) return { ok: false, render: `Unknown service "${s}"` };
        const h = world.getServiceHealth(s)!;
        return { ok: true, render: fmtHealth(h), data: h };
      }
      case "query_runbooks": {
        const q = String(args.query ?? "");
        const k = Math.min(Number(args.k ?? 4) || 4, 10);
        const hits = ragIndex.query(q, k);
        if (hits.length === 0) return { ok: true, render: `No runbook matches for "${q}".`, data: [] };
        return {
          ok: true,
          render: [
            `Top ${hits.length} knowledge-base matches for "${q}":`,
            ...hits.map((h, i) =>
              `[${i + 1}] score=${h.score.toFixed(2)} ${h.docPath} § ${h.heading}\n    ${h.snippet}`,
            ),
          ].join("\n"),
          data: hits,
        };
      }
      case "list_services": {
        const all = world.getHealth();
        return { ok: true, render: ["Fleet roster:", ...all.map(fmtHealth)].join("\n"), data: all };
      }
      default:
        return { ok: false, render: `Unknown tool "${name}"` };
    }
  } catch (err) {
    return { ok: false, render: `Tool ${name} failed: ${(err as Error).message}` };
  }
}
