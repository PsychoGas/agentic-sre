/** Architecture — the honest system diagram, revealed on scroll. */
import { useEffect, useRef } from "react";

const NODES = [
  { col: "1", label: "Monitoring", sub: "Prometheus / any webhook", tone: "steel" },
  { col: "1", label: "Ingestion API", sub: "Express · zod validation · dedupe", tone: "steel" },
  { col: "2", label: "Agent brain", sub: "Gemini / Groq / deterministic", tone: "amber" },
  { col: "2", label: "RAG engine", sub: "BM25 over runbooks & post-mortems", tone: "amber" },
  { col: "2", label: "Fleet tools", sub: "logs · metrics · knowledge base", tone: "amber" },
  { col: "3", label: "Human gate", sub: "approve / reject — always you", tone: "green" },
  { col: "3", label: "Guarded executor", sub: "safety rules · audit trail", tone: "green" },
];

export function Architecture() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const rows = el.querySelectorAll("[data-row]");
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => {
          if (e.isIntersecting) {
            (e.target as HTMLElement).style.opacity = "1";
            (e.target as HTMLElement).style.transform = "none";
          }
        });
      },
      { threshold: 0.25 },
    );
    rows.forEach((r, i) => {
      (r as HTMLElement).style.transitionDelay = `${i * 90}ms`;
      obs.observe(r);
    });
    return () => obs.disconnect();
  }, []);

  return (
    <section id="architecture" ref={ref} className="bg-grid border-b border-line">
      <div className="mx-auto max-w-6xl px-5 py-20 sm:py-28">
        <div className="mb-12 max-w-xl">
          <div className="mb-4 flex items-center gap-3 font-mono text-[11px] uppercase tracking-[var(--tracking-panel)] text-phosphor">
            <span className="h-px w-8 bg-phosphor/60" />
            Architecture
          </div>
          <h2 className="font-display text-3xl font-semibold tracking-tight text-snow sm:text-4xl">
            Autonomy where it's safe. A human everywhere it isn't.
          </h2>
          <p className="mt-4 leading-relaxed text-fog">
            The agent has read tools and one write path — a proposal queue that
            only a person can release. Every action is persisted to an audit
            trail.
          </p>
        </div>

        <div className="grid gap-5 lg:grid-cols-3">
          <div className="space-y-3">
            {NODES.filter((n) => n.col === "1").map((n) => (
              <Node key={n.label} {...n} />
            ))}
          </div>
          <div className="space-y-3 lg:border-x lg:border-dashed lg:border-line lg:px-5">
            {NODES.filter((n) => n.col === "2").map((n) => (
              <Node key={n.label} {...n} />
            ))}
          </div>
          <div className="space-y-3">
            {NODES.filter((n) => n.col === "3").map((n) => (
              <Node key={n.label} {...n} />
            ))}
          </div>
        </div>

        <p className="mt-8 font-mono text-[11px] leading-relaxed text-dim">
          stack: express + node:sqlite + local BM25 RAG + gemini/groq failover chain + react/vite/gsap tailwind v4
        </p>
      </div>
    </section>
  );
}

function Node({ label, sub, tone }: { label: string; sub: string; tone: string }) {
  const border =
    tone === "amber"
      ? "border-phosphor/40 bg-phosphor-wash"
      : tone === "green"
        ? "border-ok/30 bg-ok/5"
        : "border-line bg-panel";
  return (
    <div data-row className={`rounded-lg border ${border} p-4 opacity-0 transition-all duration-700`} style={{ transform: "translateY(14px)" }}>
      <div className="font-display text-sm font-semibold uppercase tracking-wide text-snow">{label}</div>
      <div className="mt-0.5 font-mono text-[11px] text-fog">{sub}</div>
    </div>
  );
}
