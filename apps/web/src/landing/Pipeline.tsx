/**
 * Signature scroll moment: the signal path.
 * A fault travels left-to-right through SENTINEL's five stations while the
 * page is pinned; an amber pulse rides the rail in lock-step with scroll.
 */
import { useEffect, useRef } from "react";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";

gsap.registerPlugin(ScrollTrigger);

interface Station {
  n: string;
  name: string;
  blurb: string;
  artifact: string[];
}

const STATIONS: Station[] = [
  {
    n: "01",
    name: "Ingest",
    blurb: "Alertmanager webhooks hit the ingestion API. Payloads are validated, fingerprinted and deduped before anything wakes up.",
    artifact: [
      "POST /api/webhooks/alerts",
      "{ \"alerts\": [{",
      "    \"alertname\": \"DatabaseDeadlockSpike\",",
      "    \"service\": \"payments-db\",",
      "    \"severity\": \"critical\" }] }",
      "→ INC-8159101B opened · investigating",
    ],
  },
  {
    n: "02",
    name: "Investigate",
    blurb: "The agent pulls the last 50 log lines and current metrics itself — no human dashboard archaeology.",
    artifact: [
      "fetch_logs(payments-db, lines=50)",
      "  ERROR deadlock detected txnid=4492011",
      "get_metrics(payments-db)",
      "  cpu=71% mem=74% err=22%",
      "✓ signature captured in 2.1s",
    ],
  },
  {
    n: "03",
    name: "Consult",
    blurb: "A RAG query over your runbooks and post-mortems surfaces the exact procedure — and the past incident that matches.",
    artifact: [
      "query_runbooks(\"deadlock spike payments-db\")",
      "→ runbook-db-deadlocks.md § mitigation",
      "    score 10.46",
      "→ postmortem-2026-03-14.md",
      "    same pattern, root cause known",
    ],
  },
  {
    n: "04",
    name: "Propose",
    blurb: "Logs + metrics + runbook become one exact remediation — safety-analyzed, risk-rated, and gated behind a human click.",
    artifact: [
      "$ psql -c \"SELECT pg_terminate_backend(pid) …\"",
      "$ psql -c \"ALTER DATABASE … SET lock_timeout='2s'\"",
      "confidence 96% · risk medium",
      "rollback provided",
      "[ APPROVE ]  [ REJECT ]   ← you decide",
    ],
  },
  {
    n: "05",
    name: "Resolve",
    blurb: "On approval the guarded executor runs each step, streams output live, verifies recovery and closes the loop with an audit trail.",
    artifact: [
      "▸ executing plan (mode=simulate)",
      "pg_terminate_backend → (2 rows)",
      "ALTER DATABASE",
      "✓ all checks passed — recovering",
      "INC-8159101B resolved · audited",
    ],
  },
];

export function Pipeline() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<SVGPathElement>(null);
  const pulseRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const mm = gsap.matchMedia();

    mm.add("(min-width: 1024px)", () => {
      if (reduced) return;
      const track = trackRef.current!;
      const total = track.scrollWidth - window.innerWidth;

      const tween = gsap.to(track, {
        x: -total,
        ease: "none",
        scrollTrigger: {
          trigger: wrapRef.current,
          start: "top top",
          end: () => `+=${total}`,
          pin: true,
          scrub: 0.6,
          invalidateOnRefresh: true,
          onUpdate: (self) => {
            // pulse rides the rail
            const rail = railRef.current;
            const pulse = pulseRef.current;
            if (rail && pulse) {
              const pt = rail.getPointAtLength(rail.getTotalLength() * self.progress);
              pulse.style.transform = `translate(${pt.x}px, ${pt.y}px)`;
            }
            // light stations as the pulse passes
            STATIONS.forEach((_, i) => {
              const el = document.getElementById(`station-${i}`);
              if (!el) return;
              const local = self.progress * (STATIONS.length - 1) - i;
              el.classList.toggle("station-active", local > -0.35 && local < 1);
              el.classList.toggle("station-done", local >= 1);
            });
          },
        },
      });
      return () => {
        tween.scrollTrigger?.kill();
        tween.kill();
      };
    });

    return () => mm.revert();
  }, []);

  return (
    <section id="pipeline" ref={wrapRef} className="relative overflow-hidden border-y border-line bg-ink">
      <div className="mx-auto flex h-full max-w-6xl flex-col justify-center px-5 py-20 lg:h-screen lg:py-0">
        <div className="mb-10 max-w-xl lg:mb-14">
          <div className="mb-4 flex items-center gap-3 font-mono text-[11px] uppercase tracking-[var(--tracking-panel)] text-phosphor">
            <span className="h-px w-8 bg-phosphor/60" />
            How it works
          </div>
          <h2 className="font-display text-3xl font-semibold tracking-tight text-snow sm:text-4xl">
            One signal path, from page to fix.
          </h2>
          <p className="mt-3 hidden leading-relaxed text-fog lg:block">
            Scroll to follow an alert through the system — every step is
            logged, every artifact real.
          </p>
        </div>

        {/* rail */}
        <div className="relative mb-6 hidden h-8 lg:block" aria-hidden>
          <svg className="absolute inset-x-0 top-1/2 h-8 w-[220%] -translate-y-1/2" viewBox="0 0 2200 32" fill="none" preserveAspectRatio="none">
            <path d="M0 16 H2200" stroke="#232836" strokeWidth="2" />
            <path
              ref={railRef}
              d="M40 16 H2160"
              stroke="#2E3547"
              strokeWidth="2"
              strokeDasharray="6 7"
            />
          </svg>
          <div
            ref={pulseRef}
            className="absolute left-0 top-1/2 size-2.5 -translate-x-1/2 rounded-full bg-phosphor shadow-[0_0_14px_4px_rgba(255,174,61,0.45)]"
            style={{ transform: "translate(40px, 50%)" }}
          />
        </div>

        {/* stations */}
        <div ref={trackRef} className="grid gap-5 lg:w-max lg:grid-flow-col lg:gap-8">
          {STATIONS.map((st, i) => (
            <article
              key={st.n}
              id={`station-${i}`}
              className="station-card rounded-lg border border-line bg-panel p-6 transition-colors duration-500 lg:w-[430px]"
            >
              <header className="mb-4 flex items-baseline gap-3">
                <span className="font-mono text-xs text-dim">{st.n}</span>
                <h3 className="font-display text-xl font-semibold uppercase tracking-wide text-snow">
                  {st.name}
                </h3>
                <span className="ml-auto h-px flex-1 bg-line transition-colors duration-500" />
              </header>
              <p className="mb-5 min-h-[72px] text-sm leading-relaxed text-fog">{st.blurb}</p>
              <pre className="overflow-x-auto rounded-md border border-line bg-abyss p-4 font-mono text-[11px] leading-relaxed text-fog">
{st.artifact.join("\n")}
              </pre>
            </article>
          ))}
        </div>
      </div>

      <style>{`
        .station-active { border-color: rgba(255,174,61,0.45); background: #171b25; }
        .station-active pre { color: #e8eaf0; }
        .station-done .ml-auto { background: rgba(255,174,61,0.5); }
      `}</style>
    </section>
  );
}
