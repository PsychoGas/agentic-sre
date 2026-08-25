import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { HeroTerminal } from "./HeroTerminal";
import type { ServiceHealth } from "@sentinel/shared";
import { api } from "@/lib/api";

export function Hero() {
  const [fleet, setFleet] = useState<ServiceHealth[]>([]);

  useEffect(() => {
    api
      .fleet()
      .then((f) => setFleet(f.services))
      .catch(() => setFleet([]));
  }, []);

  const unhealthy = fleet.filter((s) => !s.healthy).length;

  return (
    <section className="bg-grid relative overflow-hidden pt-14">
      {/* phosphor horizon glow */}
      <div
        aria-hidden
        className="pointer-events-none absolute -top-40 left-1/2 h-[480px] w-[900px] -translate-x-1/2 rounded-full opacity-[0.07]"
        style={{ background: "radial-gradient(ellipse, #FFAE3D 0%, transparent 65%)" }}
      />
      <div className="mx-auto grid max-w-6xl gap-12 px-5 pb-20 pt-16 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:pt-24">
        <div>
          <div className="mb-5 flex items-center gap-3 font-mono text-[11px] uppercase tracking-[var(--tracking-panel)] text-phosphor">
            <span className="h-px w-8 bg-phosphor/60" />
            Autonomous incident response
          </div>
          <h1 className="font-display text-5xl font-bold leading-[1.02] tracking-tight text-snow sm:text-6xl lg:text-[4.4rem]">
            3 a.m.,
            <br />
            <span className="phosphor-text">handled.</span>
          </h1>
          <p className="mt-6 max-w-lg text-[15px] leading-relaxed text-fog sm:text-base">
            SENTINEL investigates every production alert on its own — pulls the
            logs, checks the metrics, consults your runbooks — then drafts the
            exact fix and waits for your one-click approval.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Button size="lg" onClick={() => (window.location.href = "/console")}>
              Open live console
              <span aria-hidden>→</span>
            </Button>
            <Button size="lg" variant="outline" onClick={() => document.getElementById("pipeline")?.scrollIntoView({ behavior: "smooth" })}>
              Watch it work
            </Button>
          </div>

          {/* fleet status strip — real data when the API is up */}
          {fleet.length > 0 && (
            <div className="mt-10 border-t border-line/70 pt-4">
              <div className="mb-2 font-mono text-[10px] uppercase tracking-[var(--tracking-panel)] text-dim">
                Fleet · {unhealthy === 0 ? "all systems nominal" : `${unhealthy} degraded`}
              </div>
              <div className="flex flex-wrap gap-x-5 gap-y-1.5 font-mono text-[11px] text-fog">
                {fleet.slice(0, 8).map((s) => (
                  <span key={s.service} className="flex items-center gap-1.5">
                    <span
                      className={`size-1.5 rounded-full ${s.healthy ? "bg-ok/80" : "bg-critical"}`}
                    />
                    {s.service}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <HeroTerminal />
      </div>
    </section>
  );
}
