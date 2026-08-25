import { useState } from "react";
import type { Proposal } from "@sentinel/shared";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export function ProposalCard({
  proposal,
  safety,
  canDecide,
  onApprove,
  onReject,
}: {
  proposal: Proposal;
  safety?: Proposal["safety"];
  canDecide: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  const [showRollback, setShowRollback] = useState(false);
  const [copied, setCopied] = useState(false);
  const pct = Math.round(proposal.confidence * 100);

  const copy = async () => {
    await navigator.clipboard.writeText(proposal.fix.script).catch(() => undefined);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <div className="rounded-lg border border-phosphor/30 bg-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2.5">
          <span className="font-display text-sm font-semibold uppercase tracking-wide text-snow">
            Proposed remediation
          </span>
          <Badge variant={proposal.fix.risk === "low" ? "green" : proposal.fix.risk === "medium" ? "amber" : "red"}>
            risk {proposal.fix.risk}
          </Badge>
          <Badge variant="neutral">{proposal.fix.kind}</Badge>
        </div>
        <div className="flex items-center gap-3" title={`model: ${proposal.reasoningModel}`}>
          {/* confidence meter */}
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase tracking-wider text-dim">confidence</span>
            <div className="h-1.5 w-28 overflow-hidden rounded-full bg-line-2">
              <div
                className={cn("h-full rounded-full", pct >= 85 ? "bg-ok" : pct >= 60 ? "bg-phosphor" : "bg-critical")}
                style={{ width: `${pct}%` }}
              />
            </div>
            <span className="font-mono text-xs text-snow">{pct}%</span>
          </div>
        </div>
      </div>

      <div className="grid gap-5 p-4 lg:grid-cols-2">
        <div className="space-y-4">
          <Section label="Diagnosis">{proposal.diagnosis}</Section>
          <Section label="Root cause">{proposal.rootCause}</Section>
          {safety && (
            <Section label="Safety gate">
              <div className="flex flex-wrap gap-1.5">
                {safety.verdict === "allow" ? (
                  <Badge variant="green">✓ allowed</Badge>
                ) : (
                  <Badge variant="red">blocked: {safety.blockedReasons.join("; ")}</Badge>
                )}
                {safety.warnings.map((w) => (
                  <Badge key={w} variant="amber">⚠ {w}</Badge>
                ))}
              </div>
            </Section>
          )}
          {proposal.runbookRefs.length > 0 && (
            <Section label="Runbook citations">
              <ul className="space-y-1 font-mono text-[11px] text-info">
                {proposal.runbookRefs.map((r, i) => (
                  <li key={i}>
                    → {r.path}
                    {r.section ? ` § ${r.section}` : ""}
                    {r.score ? <span className="text-dim"> · score {r.score.toFixed(2)}</span> : null}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        <div className="space-y-4">
          <div>
            <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-dim">
              Fix script
            </div>
            <div className="group relative">
              <pre className="max-h-64 overflow-auto rounded-md border border-line bg-abyss p-3.5 font-mono text-[11.5px] leading-relaxed text-snow">
                {proposal.fix.script}
              </pre>
              <button
                onClick={copy}
                className="absolute right-2 top-2 cursor-pointer rounded border border-line-2 bg-panel px-2 py-1 font-mono text-[10px] text-fog opacity-0 transition-opacity hover:text-snow group-hover:opacity-100"
              >
                {copied ? "copied ✓" : "copy"}
              </button>
            </div>
          </div>

          {proposal.fix.rollback && (
            <div>
              <button
                onClick={() => setShowRollback((v) => !v)}
                className="cursor-pointer font-mono text-[10px] uppercase tracking-wider text-dim hover:text-fog"
              >
                {showRollback ? "▾" : "▸"} rollback plan
              </button>
              {showRollback && (
                <pre className="mt-1.5 rounded-md border border-line bg-abyss p-3 font-mono text-[11px] leading-relaxed text-fog">
                  {proposal.fix.rollback}
                </pre>
              )}
            </div>
          )}

          <div className="flex gap-2.5 pt-1">
            <Button size="lg" disabled={!canDecide} onClick={onApprove} className="flex-1">
              Approve &amp; execute
            </Button>
            <Button size="lg" variant="danger" disabled={!canDecide} onClick={onReject}>
              Reject
            </Button>
          </div>
          {!canDecide && (
            <p className="font-mono text-[10px] text-dim">
              decision locked — incident is no longer awaiting approval
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-dim">{label}</div>
      <div className="text-[13px] leading-relaxed text-fog">{children}</div>
    </div>
  );
}
