export function Footer() {
  return (
    <footer className="bg-ink">
      <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 py-12 sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2.5">
            <svg width="18" height="18" viewBox="0 0 32 32" aria-hidden>
              <path d="M16 4 L28 25 H4 Z" fill="none" stroke="#FFAE3D" strokeWidth="2.4" strokeLinejoin="round" />
              <circle cx="16" cy="19.5" r="2.2" fill="#FFAE3D" />
            </svg>
            <span className="font-display text-xs font-bold tracking-[0.28em] text-snow">SENTINEL</span>
          </div>
          <p className="mt-2 max-w-sm text-xs leading-relaxed text-dim">
            An autonomous Site Reliability Engineer that investigates, cites
            your runbooks, and never ships a fix without a human click.
          </p>
        </div>
        <div className="font-mono text-[11px] leading-relaxed text-dim">
          <div>express · node:sqlite · bm25 rag · gemini / groq · react · gsap</div>
          <div className="mt-1">simulation-safe by default — nothing touches real infrastructure</div>
        </div>
      </div>
    </footer>
  );
}
