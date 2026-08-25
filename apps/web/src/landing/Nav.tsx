import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";

export function Nav() {
  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-line/60 bg-ink/80 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-5">
        <Link to="/" className="flex items-center gap-2.5">
          <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden>
            <path d="M16 4 L28 25 H4 Z" fill="none" stroke="#FFAE3D" strokeWidth="2.4" strokeLinejoin="round" />
            <circle cx="16" cy="19.5" r="2.2" fill="#FFAE3D" />
          </svg>
          <span className="font-display text-sm font-bold tracking-[0.28em] text-snow">
            SENTINEL
          </span>
        </Link>
        <nav className="hidden items-center gap-7 text-[13px] text-fog md:flex">
          <a href="/#pipeline" className="transition-colors hover:text-snow">How it works</a>
          <a href="/#demo" className="transition-colors hover:text-snow">Live demo</a>
          <a href="/#architecture" className="transition-colors hover:text-snow">Architecture</a>
        </nav>
        <Button size="sm" variant="primary" onClick={() => (window.location.href = "/console")}>
          Open console
        </Button>
      </div>
    </header>
  );
}
