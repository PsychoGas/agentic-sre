/** Typed client for the SENTINEL API. Same origin — vite proxies in dev. */
import type {
  Alert,
  AgentStep,
  Execution,
  Incident,
  Proposal,
  RunbookDoc,
  ServiceHealth,
  SystemStatus,
} from "@sentinel/shared";

const jsonHeaders = { "Content-Type": "application/json" };

async function handle<T>(res: Response): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error((body as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return res.json() as Promise<T>;
}

export interface IncidentDetail {
  incident: Incident;
  steps: AgentStep[];
  proposal: Proposal | null;
  execution: Execution | null;
}

export const api = {
  incidents: () =>
    fetch("/api/incidents").then((r) => handle<{ incidents: Incident[] }>(r)),

  incident: (id: string) =>
    fetch(`/api/incidents/${id}`).then((r) => handle<IncidentDetail>(r)),

  approve: (id: string, approver: string) =>
    fetch(`/api/incidents/${id}/approve`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ approver }),
    }).then((r) => handle<{ execution: Execution }>(r)),

  reject: (id: string, approver: string, reason?: string) =>
    fetch(`/api/incidents/${id}/reject`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({ approver, reason }),
    }).then((r) => handle<{ ok: true }>(r)),

  execution: (id: string) =>
    fetch(`/api/executions/${id}`).then((r) => handle<Execution>(r)),

  fleet: () =>
    fetch("/api/fleet").then((r) => handle<{ services: ServiceHealth[]; activeScenarios: string[] }>(r)),

  scenarios: () =>
    fetch("/api/scenarios").then((r) =>
      handle<{
        scenarios: {
          id: string;
          alertName: string;
          severity: string;
          service: string;
          summary: string;
          active: boolean;
        }[];
      }>(r),
    ),

  fireScenario: (id: string) =>
    fetch(`/api/demo/fire/${id}`, { method: "POST" }).then((r) =>
      handle<{ ok: true; incidentId: string; duplicate: boolean }>(r),
    ),

  runbooks: () =>
    fetch("/api/runbooks").then((r) => handle<{ docs: RunbookDoc[]; chunks: number }>(r)),

  status: () => fetch("/api/system/status").then((r) => handle<SystemStatus>(r)),
};

export type { Alert, Incident, AgentStep, Proposal, Execution, ServiceHealth };
