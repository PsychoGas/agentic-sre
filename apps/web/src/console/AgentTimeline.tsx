import type { AgentStep } from "@sentinel/shared";
import { cn } from "@/lib/utils";

const KIND_ICON: Record<string, string> = {
  thought: "◆",
  tool_call: "▸",
  tool_result: "·",
  observation: "·",
  proposal: "✱",
  error: "✗",
};

const KIND_COLOR: Record<string, string> = {
  thought: "text-fog",
  tool_call: "text-phosphor",
  proposal: "text-ok",
  error: "text-critical",
};

export function AgentTimeline({ steps }: { steps: AgentStep[] }) {
  if (steps.length === 0) {
    return <p className="px-4 py-4 font-mono text-xs text-dim">agent idle…</p>;
  }
  return (
    <ol className="relative space-y-0 px-4 py-3">
      <span className="absolute bottom-4 left-[26px] top-6 w-px bg-line" aria-hidden />
      {steps.map((s) => (
        <li key={s.index} className="relative flex gap-3 py-1.5">
          <span
            className={cn(
              "z-10 mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-line bg-abyss font-mono text-[10px]",
              KIND_COLOR[s.kind] ?? "text-fog",
            )}
            aria-hidden
          >
            {KIND_ICON[s.kind] ?? "·"}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-mono text-xs text-snow">
                {s.toolName ? `${s.toolName}(` : ""}
                {stripMarkdown(s.title.replace(/^fetch_logs\(|^get_metrics\(|^query_runbooks\(/, ""))}
                {s.toolName ? ")" : ""}
              </span>
              {s.durationMs !== undefined && (
                <span className="shrink-0 font-mono text-[9px] text-dim">{s.durationMs}ms</span>
              )}
            </div>
            {s.detail && (
              <pre className="mt-1 max-h-32 overflow-y-auto whitespace-pre-wrap rounded border border-line/70 bg-abyss px-2.5 py-1.5 font-mono text-[10.5px] leading-relaxed text-fog">
                {trimDetail(s)}
              </pre>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Log dumps are long — show the tail where the errors live. */
function trimDetail(s: AgentStep): string {
  const lines = s.detail.split("\n");
  const MAX = 14;
  const body = lines.length <= MAX ? s.detail : ["…", ...lines.slice(-MAX)].join("\n");
  return stripMarkdown(body);
}

/** Model prose arrives with markdown; the console renders plain text. */
function stripMarkdown(text: string): string {
  return text.replace(/\*\*([^*]+)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1");
}
