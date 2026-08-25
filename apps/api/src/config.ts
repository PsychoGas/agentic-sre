/** Zero-dep .env loader + runtime configuration. */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const envPath = join(root, ".env");
if (existsSync(envPath)) {
  for (const raw of readFileSync(envPath, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 0) continue;
    const k = line.slice(0, eq).trim();
    const v = line.slice(eq + 1).trim();
    if (!(k in process.env)) process.env[k] = v;
  }
}

export type ProviderId = "gemini" | "groq" | "sentinel";

export interface ProviderConfig {
  id: ProviderId;
  label: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export const config = {
  port: Number(process.env.PORT ?? 8787),
  /** auto = best available provider; explicit values pin one. */
  providerPref: (process.env.SENTINEL_LLM ?? "auto").toLowerCase(),
  geminiModel: process.env.GEMINI_MODEL ?? "gemini-flash-latest",
  groqModel: process.env.GROQ_MODEL ?? "openai/gpt-oss-120b",
  maxAgentSteps: Number(process.env.SENTINEL_MAX_STEPS ?? 10),
  executionMode: (process.env.SENTINEL_EXECUTION_MODE ?? "simulate") === "strict" ? "strict" : "simulate",
  version: "1.0.0",
};

export function resolveProvider(): ProviderConfig {
  const geminiKey = process.env.GEMINI_API_KEY ?? "";
  const groqKey = process.env.GROQ_API_KEY ?? "";
  const pref = config.providerPref;

  const gemini: ProviderConfig = {
    id: "gemini",
    label: "Google Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    apiKey: geminiKey,
    model: config.geminiModel,
  };
  const groq: ProviderConfig = {
    id: "groq",
    label: "Groq",
    baseUrl: "https://api.groq.com/openai/v1",
    apiKey: groqKey,
    model: config.groqModel,
  };

  switch (pref) {
    case "gemini": return gemini;
    case "groq": return groq;
    case "sentinel": return { id: "sentinel", label: "Sentinel Engine (deterministic)", baseUrl: "", apiKey: "", model: "sentinel-engine@1" };
    default:
      if (geminiKey) return gemini;
      if (groqKey) return groq;
      return { id: "sentinel", label: "Sentinel Engine (deterministic)", baseUrl: "", apiKey: "", model: "sentinel-engine@1" };
  }
}
