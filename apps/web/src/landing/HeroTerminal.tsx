/**
 * The signature element: a phosphor console replaying a real agent trace,
 * typed line-by-line. Content mirrors actual SENTINEL output shapes.
 */
import { useEffect, useRef, useState } from "react";

interface Line {
  text: string;
  tone: "dim" | "cmd" | "err" | "ok" | "amber";
}

const TRACE: Line[] = [
  { text: "$ sentinel watch --fleet prod", tone: "cmd" },
  { text: "[03:12:41] ALERT DatabaseDeadlockSpike · payments-db · critical", tone: "amber" },
  { text: "[03:12:42] investigating — pulling last 50 log lines", tone: "dim" },
  { text: "ERROR deadlock detected process=ledger-writer-2 txnid=4492011", tone: "err" },
  { text: "ERROR statement timeout UPDATE ledger_entries pid=4231", tone: "err" },
  { text: "[03:12:44] metrics — cpu 71% · mem 74% · err-rate 22%", tone: "dim" },
  { text: "[03:12:45] querying knowledge base … 4 hits", tone: "dim" },
  { text: "→ runbook-db-deadlocks.md § Immediate mitigation (score 10.46)", tone: "ok" },
  { text: "→ postmortem-2026-03-14-checkout-outage.md (same pattern)", tone: "ok" },
  { text: "[03:12:52] root cause: unindexed FK forces lock escalation", tone: "dim" },
  { text: "$ psql -c \"SELECT pg_terminate_backend(pid) FROM pg_stat_activity …\"", tone: "cmd" },
  { text: "$ psql -c \"ALTER DATABASE payments SET lock_timeout='2s'\"", tone: "cmd" },
  { text: "[03:13:02] proposal ready · confidence 96% · risk medium", tone: "amber" },
  { text: "awaiting human approval ▍", tone: "ok" },
];

const TONE_CLASS: Record<Line["tone"], string> = {
  dim: "text-dim",
  cmd: "text-snow",
  err: "text-critical/90",
  ok: "text-ok/90",
  amber: "text-phosphor",
};

export function HeroTerminal() {
  const [lines, setLines] = useState<string[]>([]);
  const [tones, setTones] = useState<Line["tone"][]>([]);
  const [current, setCurrent] = useState("");
  const [tone, setTone] = useState<Line["tone"]>("dim");
  const idx = useRef(0);
  const char = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      setLines(TRACE.map((l) => l.text));
      setTones(TRACE.map((l) => l.tone));
      setCurrent("");
      return;
    }

    const tick = () => {
      const line = TRACE[idx.current % TRACE.length]!;
      if (char.current <= line.text.length) {
        setCurrent(line.text.slice(0, char.current));
        setTone(line.tone);
        char.current += line.text.startsWith("$") ? 3 : 2;
        timer.current = setTimeout(tick, 14);
      } else {
        setLines((prev) => [...prev.slice(-13), line.text]);
        setTones((prev) => [...prev.slice(-13), line.tone]);
        setCurrent("");
        char.current = 0;
        idx.current += 1;
        const pause = line.tone === "amber" || line.text.startsWith("[") ? 500 : 180;
        timer.current = setTimeout(tick, pause);
      }
    };
    timer.current = setTimeout(tick, 600);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  return (
    <div className="overflow-hidden rounded-lg border border-line-2 bg-abyss shadow-[0_0_60px_rgba(255,174,61,0.05)]">
      {/* terminal chrome */}
      <div className="flex items-center gap-2 border-b border-line bg-panel px-4 py-2.5">
        <span className="size-2 rounded-full bg-critical/70" />
        <span className="size-2 rounded-full bg-phosphor/60" />
        <span className="size-2 rounded-full bg-ok/60" />
        <span className="ml-2 font-mono text-[11px] tracking-wider text-dim">
          sentinel@watch-floor — investigation feed
        </span>
        <span className="ml-auto flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[var(--tracking-panel)] text-ok">
          <span className="relative flex size-1.5">
            <span className="absolute inline-flex size-full animate-ping rounded-full bg-ok opacity-60" />
            <span className="relative inline-flex size-1.5 rounded-full bg-ok" />
          </span>
          live
        </span>
      </div>
      {/* screen */}
      <div className="h-[340px] space-y-1.5 overflow-hidden p-4 font-mono text-[11.5px] leading-relaxed sm:text-xs">
        {lines.map((l, i) => (
          <div key={`${i}-${l.slice(0, 12)}`} className={TONE_CLASS[tones[i] ?? "dim"]}>
            {l}
          </div>
        ))}
        {current && <div className={`${TONE_CLASS[tone]} caret-blink`}>{current}</div>}
      </div>
    </div>
  );
}
