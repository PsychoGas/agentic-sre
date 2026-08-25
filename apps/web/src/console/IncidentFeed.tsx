import type { Incident } from "@sentinel/shared";
import { cn, timeAgo } from "@/lib/utils";

const STATUS_STYLE: Record<string, string> = {
  investigating: "text-info border-info/30 bg-info/10",
  awaiting_approval: "text-phosphor border-phosphor/40 bg-phosphor-wash animate-pulse",
  remediating: "text-info border-info/30 bg-info/10 animate-pulse",
  resolved: "text-ok border-ok/30 bg-ok/10",
  rejected: "text-dim border-line-2 bg-panel",
  failed: "text-critical border-critical/35 bg-critical/10",
};

const STATUS_LABEL: Record<string, string> = {
  investigating: "investigating",
  awaiting_approval: "awaiting approval",
  remediating: "remediating",
  resolved: "resolved",
  rejected: "rejected",
  failed: "failed",
};

export function IncidentFeed({
  incidents,
  selected,
  onSelect,
}: {
  incidents: Incident[];
  selected: string | null;
  onSelect: (id: string) => void;
}) {
  return (
    <div className="flex h-full flex-col overflow-hidden rounded-lg border border-line bg-panel">
      <div className="border-b border-line px-4 py-2.5 font-display text-[11px] font-semibold uppercase tracking-[var(--tracking-panel)] text-dim">
        Incidents · {incidents.length}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {incidents.length === 0 && (
          <p className="px-4 py-6 text-sm leading-relaxed text-dim">
            No incidents yet. Fire a fault scenario below to see SENTINEL work.
          </p>
        )}
        {incidents.map((inc) => (
          <button
            key={inc.id}
            onClick={() => onSelect(inc.id)}
            className={cn(
              "block w-full cursor-pointer border-b border-line/60 px-4 py-3 text-left transition-colors hover:bg-panel-2",
              selected === inc.id && "bg-panel-2",
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] uppercase tracking-wider text-dim">{inc.id}</span>
              <span className={cn("rounded-full border px-1.5 py-px font-mono text-[9px] uppercase tracking-[0.12em]", STATUS_STYLE[inc.status])}>
                {STATUS_LABEL[inc.status]}
              </span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <span
                className={cn(
                  "size-1.5 shrink-0 rounded-full",
                  inc.alert.severity === "critical" ? "bg-critical" : inc.alert.severity === "warning" ? "bg-phosphor" : "bg-info",
                )}
              />
              <span className="truncate text-[13px] font-medium text-snow">{inc.title}</span>
            </div>
            <div className="mt-0.5 font-mono text-[10px] text-dim">{timeAgo(inc.createdAt)}</div>
          </button>
        ))}
      </div>
    </div>
  );
}
