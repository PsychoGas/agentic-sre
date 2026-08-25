# SENTINEL — Agentic SRE · Master Build Plan

> An autonomous AI Site Reliability Engineer that ingests production alerts,
> investigates with tool-calling + RAG over internal runbooks, proposes exact
> fixes (CLI / Terraform), and waits for a human to approve execution.

**Status legend:** [ ] todo · [~] in progress · [x] done

---

## 0 · Ground Rules
- Monorepo: `apps/api` (Express+TS), `apps/web` (Vite+React+TS), `packages/shared` (types).
- Backend must run **100% offline by default** ("Sentinel Engine" deterministic
  agent) and transparently upgrade to real LLMs (OpenAI-compatible / Anthropic)
  when API keys are present. Same tool-calling contract either way.
- Persistence: **node:sqlite** (built into Node 26) — zero native deps.
- Realtime: Server-Sent Events.
- Granular commits after every coherent unit. Conventional commits.
- Every feature is covered by tests before moving on.

## 1 · Architecture Decisions (ADR summary)
| # | Decision | Rationale |
|---|----------|-----------|
| 1 | Express 5 + TypeScript | Requested webhook layer; TS for safety |
| 2 | node:sqlite (`DatabaseSync`) | Production-grade store w/o native builds |
| 3 | Local TF-IDF/BM25 vector store | True offline RAG; chunked Markdown, cosine rank, citations |
| 4 | Provider-agnostic agent loop | OpenAI-compatible + Anthropic adapters + deterministic fallback |
| 5 | Simulated infra "world" | Deterministic log/metrics generators per fault scenario |
| 6 | Guardrailed executor | simulate-by-default, allowlist-gated strict mode, full audit trail |
| 7 | SSE over WebSocket | One-way event stream is enough; simpler, proxy-friendly |
| 8 | Vite + React + Tailwind v4 + shadcn/ui + GSAP ScrollTrigger | Modern scroll-based frontend |
| 9 | Vitest + Supertest (API), Playwright (E2E) | Layered test pyramid |

## 2 · Milestones

### M1 — Foundation
- [x] Env audit (node 26, npm registry OK)
- [ ] Root workspace, tsconfigs, eslint-free minimal tooling
- [ ] `packages/shared`: domain types (Alert, Incident, ToolCall, Proposal, Execution…)
- [ ] plan.md + .gitignore + first commits

### M2 — Simulated Infra World
- [ ] Service fleet registry (8 services: api-gateway, auth-service, payments-db…)
- [ ] Log ring-buffers w/ scenario-aware generators (last N lines queryable)
- [ ] Metrics time-series generator (CPU/MEM/latency/error-rate)
- [ ] Fault scenarios: HIGH_CPU, DB_DEADLOCK, MEMORY_LEAK, DISK_PRESSURE,
      CERT_EXPIRY, CACHE_THRASH, OOM_KILL_LOOP, QUEUE_BACKLOG

### M3 — Alert Ingestion
- [ ] `POST /api/webhooks/alerts` — zod-validated, Alertmanager-compatible
- [ ] Dedupe/fingerprinting, severity mapping, incident creation
- [ ] Async pipeline trigger (investigation kicks off immediately)

### M4 — RAG Diagnostic Engine
- [ ] Markdown corpus: 6 runbooks + 4 post-mortems (realistic content)
- [ ] Chunker (heading-aware, overlap), TF-IDF index, BM25 re-ranker
- [ ] SQLite-backed vector store, `queryRunbooks()` w/ scored citations
- [ ] Re-index endpoint + corpus hot-reload

### M5 — Tool-Calling Agent
- [ ] Tool defs: `fetch_logs`, `get_metrics`, `query_runbooks`, `list_similar_incidents`
- [ ] Agent loop w/ max-steps guard, evidence ledger, structured final proposal
- [ ] Sentinel Engine (deterministic reasoner) — signature matching → runbook → fix template
- [ ] OpenAI-compatible adapter + Anthropic adapter (fetch-based, no SDK bloat)
- [ ] claude-api skill consulted for Anthropic model IDs/params

### M6 — Approvals & Execution
- [ ] Proposal model: diagnosis, root cause, evidence[], confidence, fix{type,script}
- [ ] Command safety analyzer (deny rm -rf, drop database, fork bombs…)
- [ ] `POST /incidents/:id/approve|reject` → ExecutionEngine (simulate default /
      strict allowlist mode) streaming step output
- [ ] Audit trail table, immutable execution logs

### M7 — Realtime & Dashboard APIs
- [ ] SSE hub `/api/stream` (incident.*, agent.step, proposal.ready, execution.*)
- [ ] REST: list/get incidents, executions, runbooks, fleet status

### M8 — Frontend
- [ ] Design system: palette (color-expert informed), typography, tokens
- [ ] shadcn/ui primitives + magic(21st.dev) components where useful
- [ ] **Landing page**: scroll-driven narrative (GSAP ScrollTrigger): hero →
      problem → how-it-works pipeline → live demo CTA → architecture → footer
- [ ] **Operations console**: incident feed, investigation timeline w/ live agent
      steps, proposal diff view (CLI/Terraform), approve/reject flow, execution log
      terminal, fleet status strip
- [ ] Responsive, accessible, dark ops aesthetic (not generic AI slop)

### M9 — Quality Gates
- [ ] Vitest: ingestion validation, dedupe, RAG relevance assertions,
      agent determinism, safety analyzer blocks hostile commands
- [ ] Supertest: full API surface incl. SSE smoke
- [ ] Playwright: landing scroll journey + dashboard E2E (inject alert → watch
      agent investigate → approve → see execution succeed)
- [ ] `npm run build` clean for api + web

### M10 — Ship
- [ ] README.md (descriptive: what/how/stack/architecture diagram/runbook)
- [ ] docs/ARCHITECTURE.md deep-dive
- [ ] GitHub repo via MCP, push granular history
- [ ] Final verification pass (build + tests green)

## 3 · Risk Register
- Node 26 + Vite/Tailwind edge cases → pin versions, verify early.
- Playwright browser download → use system chromium if available.
- GitHub MCP auth scope unknown → verify before M10; fallback to gh CLI/git remote.
