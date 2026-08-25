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

### M1 — Foundation ✅
- [x] Env audit (node 26, npm registry OK)
- [x] Root workspace, tsconfigs, eslint-free minimal tooling
- [x] `packages/shared`: domain types (Alert, Incident, ToolCall, Proposal, Execution…)
- [x] plan.md + .gitignore + first commits

### M2 — ✅ Simulated Infra World
- [x] Service fleet registry (8 services: api-gateway, auth-service, payments-db…)
- [x] Log ring-buffers w/ scenario-aware generators (last N lines queryable)
- [x] Metrics time-series generator (CPU/MEM/latency/error-rate)
- [x] Fault scenarios: HIGH_CPU, DB_DEADLOCK, MEMORY_LEAK, DISK_PRESSURE,
      CERT_EXPIRY, CACHE_THRASH, OOM_KILL_LOOP, QUEUE_BACKLOG

### M3 — ✅ Alert Ingestion
- [x] `POST /api/webhooks/alerts` — zod-validated, Alertmanager-compatible
- [x] Dedupe/fingerprinting, severity mapping, incident creation
- [x] Async pipeline trigger (investigation kicks off immediately)

### M4 — ✅ RAG Diagnostic Engine
- [x] Markdown corpus: 6 runbooks + 4 post-mortems (realistic content)
- [x] Chunker (heading-aware, overlap), TF-IDF index, BM25 re-ranker
- [x] SQLite-backed vector store, `queryRunbooks()` w/ scored citations
- [x] Re-index endpoint + corpus hot-reload

### M5 — ✅ Tool-Calling Agent
- [x] Tool defs: `fetch_logs`, `get_metrics`, `query_runbooks`, `list_similar_incidents`
- [x] Agent loop w/ max-steps guard, evidence ledger, structured final proposal
- [x] Sentinel Engine (deterministic reasoner) — signature matching → runbook → fix template
- [x] OpenAI-compatible adapter + Anthropic adapter (fetch-based, no SDK bloat)
- [x] claude-api skill consulted for Anthropic model IDs/params

### M6 — ✅ Approvals & Execution
- [x] Proposal model: diagnosis, root cause, evidence[], confidence, fix{type,script}
- [x] Command safety analyzer (deny rm -rf, drop database, fork bombs…)
- [x] `POST /incidents/:id/approve|reject` → ExecutionEngine (simulate default /
      strict allowlist mode) streaming step output
- [x] Audit trail table, immutable execution logs

### M7 — ✅ Realtime & Dashboard APIs
- [x] SSE hub `/api/stream` (incident.*, agent.step, proposal.ready, execution.*)
- [x] REST: list/get incidents, executions, runbooks, fleet status

### M8 — ✅ Frontend
- [x] Design system: palette (color-expert informed), typography, tokens
- [x] shadcn/ui primitives + magic(21st.dev) components where useful
- [x] **Landing page**: scroll-driven narrative (GSAP ScrollTrigger): hero →
      problem → how-it-works pipeline → live demo CTA → architecture → footer
- [x] **Operations console**: incident feed, investigation timeline w/ live agent
      steps, proposal diff view (CLI/Terraform), approve/reject flow, execution log
      terminal, fleet status strip
- [x] Responsive, accessible, dark ops aesthetic (not generic AI slop)

### M9 — ✅ Quality Gates
- [x] Vitest: ingestion validation, dedupe, RAG relevance assertions,
      agent determinism, safety analyzer blocks hostile commands
- [x] Supertest: full API surface incl. SSE smoke
- [x] Playwright: landing scroll journey + dashboard E2E (inject alert → watch
      agent investigate → approve → see execution succeed)
- [x] `npm run build` clean for api + web

### M10 — ✅ Ship
- [x] README.md (descriptive: what/how/stack/architecture diagram/runbook)
- [x] docs/ARCHITECTURE.md deep-dive
- [x] GitHub repo via MCP, push granular history
- [x] Final verification pass (build + tests green)

## 3 · Risk Register
- Node 26 + Vite/Tailwind edge cases → pin versions, verify early.
- Playwright browser download → use system chromium if available.
- GitHub MCP auth scope unknown → verify before M10; fallback to gh CLI/git remote.
