/**
 * The watch floor. Live incident feed + investigation detail.
 * All state arrives twice: REST on select, SSE for the stream between polls.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import type {
  AgentStep,
  ExecutionLine,
  Incident,
  Proposal,
  ServiceHealth,
} from "@sentinel/shared";
import { api, type IncidentDetail } from "@/lib/api";
import { useSentinelEvents } from "@/lib/useSentinelEvents";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Panel, PanelHeader } from "@/components/ui/panel";
import { FleetStrip } from "./FleetStrip";
import { IncidentFeed } from "./IncidentFeed";
import { AgentTimeline } from "./AgentTimeline";
import { ProposalCard } from "./ProposalCard";
import { ExecutionTerminal } from "./ExecutionTerminal";

interface ScenarioInfo {
  id: string;
  alertName: string;
  severity: string;
  service: string;
  summary: string;
}

export function ConsolePage() {
  const [incidents, setIncidents] = useState<Incident[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<IncidentDetail | null>(null);
  const [fleet, setFleet] = useState<ServiceHealth[]>([]);
  const [scenarios, setScenarios] = useState<ScenarioInfo[]>([]);
  const [liveLines, setLiveLines] = useState<ExecutionLine[]>([]);
  const [clock, setClock] = useState("");
  const [provider, setProvider] = useState("");
  const lastFetch = useRef(0);

  const refreshList = useCallback(() => {
    api.incidents().then((r) => setIncidents(r.incidents)).catch(() => undefined);
  }, []);

  const fetchDetail = useCallback((id: string) => {
    const now = Date.now();
    if (now - lastFetch.current < 350) return; // throttle event storms
    lastFetch.current = now;
    api.incident(id).then(setDetail).catch(() => undefined);
  }, []);

  useEffect(() => {
    refreshList();
    api.fleet().then((f) => setFleet(f.services)).catch(() => undefined);
    api.scenarios().then((r) => setScenarios(r.scenarios)).catch(() => undefined);
    api.status().then((s) => setProvider(s.llmProvider)).catch(() => undefined);
    const t = setInterval(() => setClock(new Date().toLocaleTimeString([], { hour12: false })), 1000);
    return () => clearInterval(t);
  }, [refreshList]);

  // Auto-select the most recent open incident for first-time viewers.
  useEffect(() => {
    if (selectedId || incidents.length === 0) return;
    const open =
      incidents.find((i) => i.status === "awaiting_approval") ??
      incidents.find((i) => i.status === "investigating") ??
      incidents[0];
    if (open) setSelectedId(open.id);
  }, [incidents, selectedId]);

  useEffect(() => {
    if (selectedId) {
      lastFetch.current = 0;
      fetchDetail(selectedId);
      setLiveLines([]);
    }
  }, [selectedId, fetchDetail]);

  useSentinelEvents((ev) => {
    switch (ev.event) {
      case "fleet.tick":
        setFleet(ev.data.services);
        break;
      case "incident.created":
        refreshList();
        setSelectedId(ev.data.incident.id);
        break;
      case "incident.updated":
        refreshList();
        if (ev.data.incident.id === selectedId) fetchDetail(ev.data.incident.id);
        break;
      case "agent.step":
        if (ev.data.incidentId === selectedId) fetchDetail(ev.data.incidentId);
        break;
      case "proposal.ready":
        refreshList();
        if (ev.data.incidentId === selectedId) fetchDetail(ev.data.incidentId);
        break;
      case "execution.line":
        if (detail?.execution?.id === ev.data.executionId || detail?.incident.status === "remediating") {
          setLiveLines((prev) =>
            prev.some((l) => l.ts === ev.data.line.ts && l.text === ev.data.line.text)
              ? prev
              : [...prev, ev.data.line],
          );
        }
        break;
      case "execution.done":
        refreshList();
        fetchDetail(ev.data.execution.incidentId);
        break;
      default:
        break;
    }
  });

  const fire = async (id: string) => {
    try {
      await api.fireScenario(id);
    } catch {
      /* surfaced via list state */
    }
  };

  const decide = async (kind: "approve" | "reject") => {
    if (!detail) return;
    try {
      if (kind === "approve") await api.approve(detail.incident.id, "on-call (you)");
      else await api.reject(detail.incident.id, "on-call (you)", "not comfortable with this fix");
      fetchDetail(detail.incident.id);
      refreshList();
    } catch (e) {
      console.error(e);
    }
  };

  const inc = detail?.incident;

  return (
    <div className="min-h-screen">
      {/* top bar */}
      <header className="sticky top-0 z-40 flex h-13 items-center gap-4 border-b border-line bg-ink/90 px-5 py-2 backdrop-blur-md">
        <Link to="/" className="flex items-center gap-2.5">
          <svg width="18" height="18" viewBox="0 0 32 32" aria-hidden>
            <path d="M16 4 L28 25 H4 Z" fill="none" stroke="#FFAE3D" strokeWidth="2.4" strokeLinejoin="round" />
            <circle cx="16" cy="19.5" r="2.2" fill="#FFAE3D" />
          </svg>
          <span className="font-display text-xs font-bold tracking-[0.28em] text-snow">SENTINEL</span>
        </Link>
        <Badge variant="amber">watch floor</Badge>
        <span className="hidden truncate font-mono text-[10px] text-dim md:block">brain: {provider || "…"}</span>
        <span className="ml-auto font-mono text-xs tabular-nums text-fog">{clock}</span>
      </header>

      <FleetStrip services={fleet} />

      <main className="mx-auto grid max-w-[1400px] gap-4 px-4 py-4 lg:grid-cols-[340px_1fr]">
        {/* feed column */}
        <div className="flex flex-col gap-4">
          <div className="h-[420px] lg:h-[calc(100vh-190px)]">
            <IncidentFeed incidents={incidents} selected={selectedId} onSelect={setSelectedId} />
          </div>

          {/* demo controls */}
          <Panel>
            <PanelHeader title="Fire a fault scenario" />
            <div className="grid grid-cols-2 gap-1.5 p-2.5">
              {scenarios.slice(0, 8).map((sc) => (
                <button
                  key={sc.id}
                  onClick={() => fire(sc.id)}
                  className="cursor-pointer rounded-md border border-line px-2 py-1.5 text-left font-mono text-[10px] leading-tight text-fog transition-colors hover:border-phosphor/50 hover:bg-phosphor-wash hover:text-snow"
                  title={sc.summary}
                >
                  {sc.alertName.replace(/([a-z])([A-Z])/g, "$1 $2")}
                </button>
              ))}
              {scenarios.length === 0 && (
                <span className="col-span-2 py-1 font-mono text-[10px] text-dim">API offline</span>
              )}
            </div>
          </Panel>
        </div>

        {/* detail column */}
        <div className="min-w-0 space-y-4">
          {!inc && (
            <Panel className="p-8 text-center">
              <p className="font-display text-sm uppercase tracking-wider text-dim">
                Select an incident — or fire one from the left
              </p>
            </Panel>
          )}

          {inc && (
            <>
              {/* alert header */}
              <Panel className="px-4 py-3.5">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span
                    className={`size-2 rounded-full ${
                      inc.alert.severity === "critical"
                        ? "animate-pulse bg-critical"
                        : "bg-phosphor"
                    }`}
                  />
                  <h1 className="font-display text-lg font-semibold tracking-tight text-snow">
                    {inc.title}
                  </h1>
                  <Badge variant={inc.alert.severity === "critical" ? "red" : "amber"}>
                    {inc.alert.severity}
                  </Badge>
                  <Badge variant="neutral">{inc.status.replace("_", " ")}</Badge>
                  <span className="ml-auto font-mono text-[11px] text-dim">{inc.id}</span>
                </div>
                <p className="mt-1.5 max-w-3xl text-[13px] leading-relaxed text-fog">
                  {inc.alert.description || inc.alert.summary}
                </p>
              </Panel>

              <Panel>
                <PanelHeader
                  title="Investigation timeline"
                  right={
                    detail && (
                      <span className="font-mono text-[10px] text-dim">
                        {detail.steps.length} steps
                      </span>
                    )
                  }
                />
                <AgentTimeline steps={detail?.steps ?? []} />
              </Panel>

              {detail?.proposal && (
                <ProposalCard
                  proposal={detail.proposal as Proposal}
                  safety={(detail.proposal as Proposal).safety ?? detail.execution?.safetyVerdict}
                  canDecide={inc.status === "awaiting_approval"}
                  onApprove={() => decide("approve")}
                  onReject={() => decide("reject")}
                />
              )}

              <ExecutionTerminal execution={detail?.execution ?? null} liveLines={liveLines} />
            </>
          )}
        </div>
      </main>
    </div>
  );
}
