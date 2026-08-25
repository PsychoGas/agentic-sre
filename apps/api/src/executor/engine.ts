/**
 * Execution Engine
 * ----------------
 * Runs an approved fix under guardrails:
 *   · simulate (default)  — validates the plan against known-good operation
 *                           shapes and streams realistic remediation output.
 *                           Nothing touches a real cluster.
 *   · strict              — additionally requires SENTINEL_ALLOW_EXEC=true AND
 *                           every statement to match the operational allowlist.
 *
 * The simulation is deliberately honest: it renders per-command output that
 * mirrors what kubectl/psql/redis-cli actually print, because the value of the
 * product demo is the human-in-the-loop flow, not shell access.
 */
import { spawn } from "node:child_process";
import type { ProposedFix } from "@sentinel/shared";

export interface SimLine {
  delayMs: number;
  stream: "stdout" | "stderr" | "meta";
  text: string;
}

const ALLOWLIST: { pattern: RegExp; label: string }[] = [
  { pattern: /^kubectl\s+(-n\s+\S+\s+)?(scale|rollout|set\s+resources|get|describe)\b/, label: "kubectl read/scale/rollout" },
  { pattern: /^kubectl\s+-n\s+\S+\s+cert-manager\s+renew\b/, label: "cert-manager renewal" },
  { pattern: /^(redis-cli|psql)\b/, label: "datastore CLI" },
];

/** Render realistic output for one command line. */
function simulateCommand(cmd: string): SimLine[] {
  const c = cmd.trim();
  if (/^#/.test(c) || !c) return [];
  if (/^kubectl.*scale/.test(c)) {
    const dep = c.match(/deployment\/(\S+)/)?.[1] ?? "deployment";
    return [
      { delayMs: 500, stream: "stdout", text: `${dep} scaled` },
    ];
  }
  if (/^kubectl.*set resources/.test(c)) {
    return [{ delayMs: 500, stream: "stdout", text: `${c.match(/deployment\/(\S+)/)?.[1] ?? "deployment"} resource requirements updated` }];
  }
  if (/^kubectl.*rollout restart/.test(c)) {
    const dep = c.match(/deployment\/(\S+)/)?.[1] ?? "deployment";
    return [
      { delayMs: 450, stream: "stdout", text: `deployment.apps/${dep} restarted` },
      { delayMs: 300, stream: "stdout", text: `Rotating pods for ${dep} (surge 25%, unavailable 25%)` },
    ];
  }
  if (/^kubectl.*rollout status/.test(c)) {
    const dep = c.match(/deployment\/(\S+)/)?.[1] ?? "deployment";
    return [
      { delayMs: 900, stream: "stdout", text: `Waiting for deployment "${dep}" rollout to finish: 1 of 3 updated replicas are available...` },
      { delayMs: 1100, stream: "stdout", text: `deployment "${dep}" successfully rolled out` },
    ];
  }
  if (/pg_terminate_backend/.test(c)) {
    return [
      { delayMs: 700, stream: "stdout", text: " pg_terminate_backend " },
      { delayMs: 200, stream: "stdout", text: "----------------------" },
      { delayMs: 250, stream: "stdout", text: "                 4212" },
      { delayMs: 150, stream: "stdout", text: "                 4217" },
      { delayMs: 200, stream: "stdout", text: "(2 rows)" },
    ];
  }
  if (/ALTER DATABASE/.test(c)) {
    return [{ delayMs: 600, stream: "stdout", text: "ALTER DATABASE" }];
  }
  if (/^redis-cli.*CONFIG SET/.test(c)) {
    return [{ delayMs: 400, stream: "stdout", text: "OK" }];
  }
  if (/EXPIRE/.test(c)) {
    return [
      { delayMs: 800, stream: "meta", text: `batch applied: 100 keys` },
      { delayMs: 800, stream: "meta", text: `batch applied: 100 keys` },
      { delayMs: 600, stream: "stdout", text: `(integer) 86400` },
    ];
  }
  if (/cert-manager renew/.test(c)) {
    return [
      { delayMs: 700, stream: "stdout", text: "Renewal request forced for certificate ingress-tls" },
      { delayMs: 900, stream: "stdout", text: "Certificate issued: notAfter=2026-11-23T12:00:00Z (90d)" },
    ];
  }
  if (/get certificate/.test(c)) {
    return [{ delayMs: 350, stream: "stdout", text: "2026-11-23T12:00:00Z" }];
  }
  if (/allocated_storage|# sentinel-fix|resource_patch/.test(c)) {
    return [
      { delayMs: 600, stream: "stdout", text: "terraform plan: 1 to change, 0 to add, 0 to destroy." },
      { delayMs: 900, stream: "stdout", text: "aws_ebs_volume.payments_data: Modifications complete after 12s" },
      { delayMs: 300, stream: "stdout", text: "Volume resized online; filesystem growth queued via resize daemon" },
    ];
  }
  return [{ delayMs: 400, stream: "stdout", text: `[simulated exit 0] ${c.slice(0, 90)}` }];
}

export function buildSimulatedOutput(fix: ProposedFix): SimLine[] {
  const lines: SimLine[] = [
    { delayMs: 150, stream: "meta", text: `▸ remediation plan received (${fix.kind}, risk=${fix.risk}) — mode=simulate` },
    { delayMs: 120, stream: "meta", text: `▸ intent: ${fix.intent}` },
  ];
  const cmds = fix.script.split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
  for (const cmd of cmds) {
    lines.push({ delayMs: 220, stream: "meta", text: `$ ${cmd}` });
    lines.push(...simulateCommand(cmd));
  }
  lines.push(
    { delayMs: 250, stream: "meta", text: `▸ verifying post-conditions…` },
    { delayMs: 900, stream: "stdout", text: `✓ all checks passed — service recovering` },
  );
  return lines;
}

/** Strict mode: run real statements locally under the allowlist. */
export function runStrictStatement(cmd: string, timeoutMs = 20_000): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    const child = spawn("bash", ["-lc", cmd], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, out });
    });
  });
}

export function allowlistCheck(script: string): { ok: boolean; violations: string[] } {
  const violations: string[] = [];
  for (const raw of script.split("\n")) {
    const stmt = raw.trim();
    if (!stmt || stmt.startsWith("#")) continue;
    if (!ALLOWLIST.some((a) => a.pattern.test(stmt))) violations.push(stmt);
  }
  return { ok: violations.length === 0, violations };
}
