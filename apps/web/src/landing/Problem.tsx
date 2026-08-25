/**
 * The nightly math of an on-call rotation — arithmetic, not invented research.
 * Counters animate as the section scrolls into view.
 */
import { useEffect, useRef, useState } from "react";

const ROWS = [
  { n: 14, unit: "alerts", label: "fire on a typical night", note: "most noise, some signal" },
  { n: 22, unit: "min", label: "median human triage per page", note: "dashboards, logs, guesswork" },
  { n: 2, unit: "responders", label: "woken for what a runbook already answers", note: "the same fix, every time" },
];

function Counter({ target }: { target: number }) {
  const [v, setV] = useState(0);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting) return;
        obs.disconnect();
        const t0 = performance.now();
        const dur = 1100;
        const step = (t: number) => {
          const p = Math.min(1, (t - t0) / dur);
          setV(Math.round(target * (1 - Math.pow(1 - p, 3))));
          if (p < 1) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      },
      { threshold: 0.5 },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [target]);
  return <span ref={ref}>{v}</span>;
}

export function Problem() {
  return (
    <section className="border-y border-line bg-panel/40">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
        <div className="mb-12 max-w-xl">
          <div className="mb-4 flex items-center gap-3 font-mono text-[11px] uppercase tracking-[var(--tracking-panel)] text-dim">
            <span className="h-px w-8 bg-line-2" />
            The nightly math
          </div>
          <h2 className="font-display text-3xl font-semibold tracking-tight text-snow sm:text-4xl">
            Your engineers are the integration point between alerts and runbooks.
          </h2>
          <p className="mt-4 leading-relaxed text-fog">
            Every page triggers the same ritual: read the alert, pull the logs,
            find the runbook, copy the fix. Humans do this at 3 a.m., bleary,
            one incident at a time.
          </p>
        </div>
        <div className="grid gap-px overflow-hidden rounded-lg border border-line bg-line sm:grid-cols-3">
          {ROWS.map((r) => (
            <div key={r.label} className="bg-panel p-6 sm:p-7">
              <div className="font-display text-5xl font-bold text-snow">
                <Counter target={r.n} />
                <span className="ml-1.5 text-lg font-medium text-phosphor">{r.unit}</span>
              </div>
              <p className="mt-3 text-sm leading-snug text-fog">{r.label}</p>
              <p className="mt-1 font-mono text-[11px] text-dim">{r.note}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
