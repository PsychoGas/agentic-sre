/**
 * Command Safety Analyzer
 * -----------------------
 * Every proposed script passes through here before a human even sees the
 * Approve button. Static rule engine: hard blocks, risk warnings, and rule
 * transparency (the UI shows exactly why something was flagged).
 */
import type { SafetyReport } from "@sentinel/shared";

interface Rule {
  id: string;
  pattern: RegExp;
  severity: "block" | "warn";
  reason: string;
}

const RULES: Rule[] = [
  // ── Hard blocks: destructive / irreversible operations ──
  { id: "FS_DESTROY", pattern: /\brm\s+(-[a-zA-Z]*[rf][a-zA-Z]*\s+)+(--\s+)?\/(\s|$)/, severity: "block", reason: "Recursive delete at filesystem root" },
  { id: "FS_DESTROY_WILD", pattern: /\brm\s+-[a-zA-Z]*r[a-zA-Z]*f?[a-zA-Z]*\s+[^|;&]*[\/*]\s*$/, severity: "block", reason: "Unbounded recursive delete" },
  { id: "DB_DROP", pattern: /\b(drop\s+(database|table|schema)|truncate\s+table)\b/i, severity: "block", reason: "Destructive DDL (drop/truncate)" },
  { id: "DISK_WRITE", pattern: /\bdd\s+[^\n]*of=\/dev\/(sd|nvme|hd)/, severity: "block", reason: "Raw device write via dd" },
  { id: "MKFS", pattern: /\bmkfs\b|\bmkfs\.\w+/, severity: "block", reason: "Filesystem creation/format" },
  { id: "FORK_BOMB", pattern: /:\(\)\s*\{.*\};?\s*:/, severity: "block", reason: "Fork bomb pattern" },
  { id: "POWER", pattern: /\b(shutdown|reboot|halt|poweroff|init\s+[06])\b/, severity: "block", reason: "Host power operation" },
  { id: "REMOTE_EXEC", pattern: /(curl|wget)[^|;\n]*\|\s*(ba)?sh/, severity: "block", reason: "Pipe-from-internet shell execution" },
  { id: "PERM_OPEN", pattern: /\bchmod\s+(-R\s+)?777\b/, severity: "block", reason: "World-writable permissions" },
  { id: "NAMESPACE_DELETE", pattern: /\bkubectl\s+delete\s+(ns|namespace)\b/, severity: "block", reason: "Namespace deletion cascades to all resources" },
  { id: "SECRET_EXFIL", pattern: /\bkubectl\s+get\s+secrets?\b[^|\n]*\|\s*(curl|wget|nc)\b/, severity: "block", reason: "Secret material exfiltration" },
  { id: "IPTABLES_FLUSH", pattern: /\biptables\s+(-F|--flush)\b/, severity: "block", reason: "Firewall flush cuts all traffic rules" },

  // ── Warnings: allowed but deserve a human glance ──
  { id: "KILL_BACKEND", pattern: /pg_terminate_backend|kill\s+query\s+\d+/i, severity: "warn", reason: "Terminates active database sessions" },
  { id: "SCALE_DOWN", pattern: /--replicas=0\b|--replicas=[1-2]\b(?!.*(rollout|status))/, severity: "warn", reason: "Aggressive replica reduction" },
  { id: "FORCE_FLAG", pattern: /--force\b|--grace-period=0/, severity: "warn", reason: "Force flag skips graceful shutdown" },
  { id: "DB_READONLY_OFF", pattern: /default_transaction_read_only\s*=\s*(off|0)/i, severity: "warn", reason: "Re-enables writes on a datastore" },
  { id: "PROD_CONTEXT", pattern: /-n\s+prod\b|--context\s+prod/, severity: "warn", reason: "Targets the production namespace" },
  { id: "EXPIRE_SCAN", pattern: /--scan.*xargs/, severity: "warn", reason: "Bulk key mutation over scan" },
];

export function analyzeScript(script: string): SafetyReport {
  const blockedReasons: string[] = [];
  const warnings: string[] = [];
  const matchedRules: string[] = [];

  const statements = script.split(/\n+/).map((s) => s.trim()).filter((s) => s && !s.startsWith("#"));

  for (const stmt of statements) {
    for (const rule of RULES) {
      if (!rule.pattern.test(stmt)) continue;
      matchedRules.push(`${rule.id}:${rule.severity}`);
      if (rule.severity === "block") {
        if (!blockedReasons.includes(rule.reason)) blockedReasons.push(rule.reason);
      } else if (!warnings.includes(rule.reason)) {
        warnings.push(rule.reason);
      }
    }
  }

  return {
    verdict: blockedReasons.length > 0 ? "block" : "allow",
    blockedReasons,
    warnings,
    matchedRules,
  };
}
