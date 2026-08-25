import type { ServiceHealth } from "@sentinel/shared";
import { cn } from "@/lib/utils";

export function FleetStrip({ services }: { services: ServiceHealth[] }) {
  return (
    <div className="flex gap-2 overflow-x-auto border-b border-line bg-panel/60 px-4 py-2">
      {services.map((s) => (
        <div
          key={s.service}
          className={cn(
            "flex shrink-0 items-center gap-2.5 rounded-md border px-3 py-1.5",
            s.healthy ? "border-line bg-panel" : "border-critical/40 bg-critical/5",
          )}
          title={`${s.service} · cpu ${s.cpu}% · mem ${s.memory}% · p99 ${s.p99LatencyMs}ms`}
        >
          <span className={cn("size-1.5 rounded-full", s.healthy ? "bg-ok/80" : "animate-pulse bg-critical")} />
          <span className="font-mono text-[11px] text-snow">{s.service}</span>
          <div className="flex gap-1" aria-hidden>
            <Meter v={s.cpu} warn={85} />
            <Meter v={s.memory} warn={90} />
          </div>
        </div>
      ))}
      {services.length === 0 && (
        <span className="py-1 font-mono text-[11px] text-dim">connecting to fleet…</span>
      )}
    </div>
  );
}

function Meter({ v, warn }: { v: number; warn: number }) {
  return (
    <div className="h-1 w-8 overflow-hidden rounded-full bg-line-2">
      <div
        className={cn("h-full rounded-full transition-all duration-700", v >= warn ? "bg-critical" : "bg-fog")}
        style={{ width: `${Math.min(100, v)}%` }}
      />
    </div>
  );
}
