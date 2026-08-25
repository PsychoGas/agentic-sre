/**
 * Live demo — fires a real fault into the running API and hands the user
 * straight to the console to watch the investigation happen.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

interface ScenarioInfo {
  id: string;
  alertName: string;
  severity: string;
  service: string;
  summary: string;
}

export function Demo() {
  const [scenarios, setScenarios] = useState<ScenarioInfo[]>([]);
  const [fired, setFired] = useState<{ incidentId: string; scenario: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api
      .scenarios()
      .then((r) => setScenarios(r.scenarios))
      .catch(() => setError("API offline — start it with npm run dev:api"));
  }, []);

  const fire = async (id: string) => {
    setBusy(id);
    setError(null);
    try {
      const res = await api.fireScenario(id);
      setFired({ incidentId: res.incidentId, scenario: id });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <section id="demo" className="border-b border-line bg-panel/40">
      <div className="mx-auto grid max-w-6xl gap-10 px-5 py-20 sm:py-28 lg:grid-cols-[1fr_1.2fr] lg:items-center">
        <div>
          <div className="mb-4 flex items-center gap-3 font-mono text-[11px] uppercase tracking-[var(--tracking-panel)] text-phosphor">
            <span className="h-px w-8 bg-phosphor/60" />
            Live demo
          </div>
          <h2 className="font-display text-3xl font-semibold tracking-tight text-snow sm:text-4xl">
            Break something. Watch it get fixed.
          </h2>
          <p className="mt-4 leading-relaxed text-fog">
            These buttons inject real fault scenarios into the simulated fleet.
            SENTINEL investigates with its actual agent loop and proposes the
            fix in the console — approval is yours to give or deny.
          </p>
          {fired && (
            <div className="mt-6 rounded-md border border-ok/30 bg-ok/5 px-4 py-3 font-mono text-xs text-ok">
              {fired.incidentId} opened ·{" "}
              <Link to="/console" className="underline underline-offset-4 hover:text-snow">
                watch it live →
              </Link>
            </div>
          )}
          {error && (
            <div className="mt-6 rounded-md border border-critical/30 bg-critical/5 px-4 py-3 font-mono text-xs text-critical">
              {error}
            </div>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          {(scenarios.length ? scenarios : FALLBACK).map((sc) => (
            <button
              key={sc.id}
              onClick={() => fire(sc.id)}
              disabled={busy !== null}
              className="group cursor-pointer rounded-lg border border-line bg-panel p-4 text-left transition-all hover:border-phosphor/50 hover:bg-panel-2 disabled:opacity-50"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-[10px] uppercase tracking-[var(--tracking-panel)] text-dim">
                  {sc.service}
                </span>
                <span
                  className={`size-1.5 rounded-full ${
                    sc.severity === "critical" ? "bg-critical" : "bg-phosphor"
                  }`}
                />
              </div>
              <div className="mt-1.5 font-display text-sm font-semibold uppercase tracking-wide text-snow">
                {busy === sc.id ? "injecting…" : sc.alertName.replace(/([a-z])([A-Z])/g, "$1 $2")}
              </div>
              <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-fog">{sc.summary}</p>
              <span className="mt-3 inline-block font-mono text-[11px] text-phosphor opacity-0 transition-opacity group-hover:opacity-100">
                fire alert →
              </span>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

const FALLBACK: ScenarioInfo[] = [
  { id: "DB_DEADLOCK", alertName: "DatabaseDeadlockSpike", severity: "critical", service: "payments-db", summary: "Deadlock rate 40x baseline" },
  { id: "HIGH_CPU", alertName: "HighCPUUsage", severity: "warning", service: "api-gateway", summary: "CPU above 90% for 10 minutes" },
];
