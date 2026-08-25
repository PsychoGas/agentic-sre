import type { Execution, ExecutionLine } from "@sentinel/shared";
import { cn } from "@/lib/utils";

export function ExecutionTerminal({
  execution,
  liveLines,
}: {
  execution: Execution | null;
  liveLines: ExecutionLine[];
}) {
  const lines = liveLines.length > 0 ? liveLines : (execution?.lines ?? []);
  if (!execution && lines.length === 0) return null;

  const status = execution?.status;
  return (
    <div className="overflow-hidden rounded-lg border border-line bg-abyss">
      <div className="flex items-center justify-between border-b border-line bg-panel px-4 py-2.5">
        <span className="font-display text-[11px] font-semibold uppercase tracking-[var(--tracking-panel)] text-dim">
          Execution · {execution?.id}
        </span>
        <span
          className={cn(
            "font-mono text-[10px] uppercase tracking-[0.14em]",
            status === "succeeded" ? "text-ok" : status === "failed" ? "text-critical" : "text-phosphor animate-pulse",
          )}
        >
          {status === "running" || status === "queued" ? "● running" : status}
        </span>
      </div>
      <div className="max-h-72 space-y-0.5 overflow-y-auto p-4 font-mono text-[11.5px] leading-relaxed">
        {lines.map((l, i) => (
          <div
            key={i}
            className={cn(
              l.stream === "meta" && "text-dim",
              l.stream === "stdout" && "text-snow/90",
              l.stream === "stderr" && "text-critical",
            )}
          >
            {l.text}
          </div>
        ))}
        {(status === "running" || status === "queued") && (
          <div className="caret-blink text-phosphor" />
        )}
      </div>
    </div>
  );
}
