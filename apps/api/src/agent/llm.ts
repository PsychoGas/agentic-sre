/**
 * LLM provider abstraction.
 *
 * One normalized chat format + one OpenAI-compatible HTTP adapter cover
 * Gemini and Groq (both expose /chat/completions with function calling).
 * The deterministic Sentinel Engine implements the same interface, so the
 * agent loop is provider-agnostic end to end.
 */
import { TOOL_SPECS, type ToolSpec } from "./tools.js";
import type { ProviderConfig } from "../config.js";

export interface ToolCallReq {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | { role: "assistant"; content: string | null; toolCalls?: ToolCallReq[] }
  | { role: "tool"; toolCallId: string; name: string; content: string };

export interface CompletionResult {
  text: string | null;
  toolCalls: ToolCallReq[];
  usageTokens: number;
}

export interface LLMAdapter {
  readonly id: string;
  readonly model: string;
  complete(messages: ChatMessage[], tools: ToolSpec[]): Promise<CompletionResult>;
}

let callCounter = 0;

export class OpenAICompatAdapter implements LLMAdapter {
  constructor(private cfg: ProviderConfig) {}

  get id(): string {
    return this.cfg.id;
  }
  get model(): string {
    return this.cfg.model;
  }

  async complete(messages: ChatMessage[], tools: ToolSpec[]): Promise<CompletionResult> {
    const body = {
      model: this.cfg.model,
      messages: messages.map((m) =>
        m.role === "assistant"
          ? {
              role: "assistant",
              content: m.content,
              ...(m.toolCalls?.length
                ? {
                    tool_calls: m.toolCalls.map((tc) => ({
                      id: tc.id,
                      type: "function" as const,
                      function: { name: tc.name, arguments: JSON.stringify(tc.args) },
                    })),
                  }
                : {}),
            }
          : m.role === "tool"
            ? { role: "tool", tool_call_id: m.toolCallId, content: m.content }
            : { role: m.role, content: m.content },
      ),
      tools: tools.length
        ? tools.map((t) => ({
            type: "function" as const,
            function: { name: t.name, description: t.description, parameters: t.parameters },
          }))
        : undefined,
      max_tokens: 4096,
    };

    const res = await fetch(`${this.cfg.baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.cfg.apiKey}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`${this.cfg.label} API ${res.status}: ${errText.slice(0, 300)}`);
    }
    const data = (await res.json()) as {
      choices: { message: { content: string | null; tool_calls?: { id: string; function: { name: string; arguments: string } }[] } }[];
      usage?: { total_tokens?: number };
    };
    const msg = data.choices[0]?.message;
    const toolCalls: ToolCallReq[] = (msg?.tool_calls ?? []).map((tc) => {
      let args: Record<string, unknown> = {};
      try { args = JSON.parse(tc.function.arguments || "{}"); } catch { /* tolerate */ }
      return { id: tc.id || `call_${++callCounter}`, name: tc.function.name, args };
    });
    return { text: msg?.content ?? null, toolCalls, usageTokens: data.usage?.total_tokens ?? 0 };
  }
}

export function makeAdapter(cfg: ProviderConfig): LLMAdapter | null {
  if (cfg.id === "sentinel") return null; // handled by SentinelBrain directly
  return new OpenAICompatAdapter(cfg);
}
