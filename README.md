<div align="center">

# ⚠ SENTINEL

**An autonomous Site Reliability Engineer.** It investigates production alerts on its own —
pulls logs, checks metrics, consults your runbooks — then drafts the exact fix and
**waits for a human to click Approve.**

*3 a.m., handled.*

</div>

---

## What is this?

SENTINEL is a complete, working agentic-SRE system built end to end:

1. **Alerts arrive** at an Express webhook (Alertmanager-compatible payloads).
2. **An AI agent investigates autonomously** using real tool calls: it fetches the last
   50 log lines from the affected service, pulls health metrics, and runs semantic
   queries over a local knowledge base of Markdown runbooks and post-mortems (RAG).
3. **It proposes an exact remediation** — a CLI script or Terraform snippet — with a
   diagnosis, root cause, evidence trail, runbook citations, confidence score, and
   rollback plan. Every proposal passes a **static safety analysis** before a human
   ever sees it.
4. **A human approves or rejects** on the operations console. Approval triggers a
   guardrailed, audited, single execution of the plan — streamed live to the dashboard.
5. The fleet recovers. Everyone goes back to sleep.

The bundled **simulated infrastructure world** (8 services, 8 realistic fault scenarios
with ground truth, live log/metric generation) means the entire loop runs out of the
box — no cloud accounts, no kubectl access, nothing real at risk.

## Quick start

```bash
npm install

# terminal 1 — the API + agent (http://localhost:8791)
npm run dev:api

# terminal 2 — the web console (http://localhost:5173)
npm run dev:web
```

Open **http://localhost:5173** → click **Open live console** → fire a fault scenario
(e.g. *Database Deadlock Spike*) → watch the agent investigate → **Approve & execute**.

### One-process production mode

```bash
npm run build          # builds shared → api → web
PORT=8080 node apps/api/dist/server.js
# serves the landing page, console and API from a single port
```

### LLM brains (optional)

SENTINEL runs **fully offline by default** on the *Sentinel Engine* — a deterministic
investigation brain with the same tool-calling contract. Add API keys to `.env` to
upgrade the reasoning, with an automatic failover chain:

```env
GEMINI_API_KEY=...   # primary brain (gemini-flash-latest)
GROQ_API_KEY=...     # fast fallback (openai/gpt-oss-120b)
```

Chain: **Gemini → Groq → Sentinel Engine**. If a provider is rate-limited or down, the
investigation transparently fails over mid-loop (the timeline shows every attempt).
No keys at all? The Sentinel Engine still produces complete, correct investigations.

## The demo scenarios

| Scenario | Fault | Fix class |
|---|---|---|
| High CPU Usage | traffic surge saturates api-gateway | `kubectl scale` + rollout |
| Database Deadlock Spike | unindexed FK → lock escalation on payments-db | terminate lock leaders, `lock_timeout` |
| Memory Leak | unbounded LRU in orders-service | raise limit + rolling restart |
| Disk Pressure | WAL growth outpaces volume | Terraform volume expansion |
| TLS Certificate Expiring | dead DNS-01 solver credential | `cert-manager renew` |
| Cache Hit-Rate Collapse | TTL-less session keys evict hot data | `redis-cli` maxmemory + TTL backfill |
| Pod OOM Kill Loop | burst jobs exceed worker limits | resource limits + restart |
| Queue Backlog | campaign volume overwhelms consumers | catch-up scaling |

Each scenario has a matching runbook and post-mortem in `apps/api/corpus/` — the same
documents the RAG engine indexes.

## Architecture

```
 Monitoring / demo injector
        │  POST /api/webhooks/alerts  (zod-validated, fingerprinted, deduped)
        ▼
┌─────────────────────────────┐      ┌──────────────────────────────┐
│  Incident pipeline          │      │  Knowledge base (RAG)        │
│  Express · node:sqlite      │◄─────│  heading-aware Markdown      │
│  SSE fan-out to dashboards  │      │  chunker · BM25 + tf-idf     │
└──────────┬──────────────────┘      │  synonym expansion · SQLite  │
           │ investigate(incident)   └──────────────────────────────┘
           ▼
┌─────────────────────────────┐      ┌──────────────────────────────┐
│  Agent loop (bounded)       │      │  Fleet tools                 │
│  Gemini → Groq → Sentinel   │─────►│  fetch_logs · get_metrics    │
│  step trace · evidence      │      │  query_runbooks · list       │
└──────────┬──────────────────┘      └──────────────────────────────┘
           │ structured Proposal (diagnosis, root cause, evidence,
           │ citations, fix script, risk, rollback, SAFETY VERDICT)
           ▼
┌─────────────────────────────┐
│  Human gate (console)       │   approve / reject — always a person
└──────────┬──────────────────┘
           │ on approval
           ▼
┌─────────────────────────────┐
│  Guarded executor           │   safety rules · simulate-by-default ·
│  audit trail · live stream  │   strict mode requires allowlist + env flag
└─────────────────────────────┘
```

Deep dive: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · build history: [plan.md](plan.md)

## The agent's tools

Defined once in `apps/api/src/agent/tools.ts` (JSON-Schema, wire-agnostic), translated
to OpenAI function-calling for Gemini/Groq and used natively by the Sentinel Engine:

| Tool | What it does |
|---|---|
| `fetch_logs` | last N lines from a service's ring buffer, optional grep |
| `get_metrics` | CPU / memory / p99 / error-rate for a service or the fleet |
| `query_runbooks` | BM25 semantic search over runbooks + post-mortems, scored |
| `list_services` | fleet roster with health |

The loop is bounded (`SENTINEL_MAX_STEPS`, default 10), records a full step trace
(shown live in the console timeline), and must converge on a schema-validated
proposal or the incident is honestly marked failed.

## Safety model

- **The agent cannot execute anything.** Its only "write" is a proposal.
- Every script passes `analyzeScript()` — 12 hard-block rules (rm -rf, DROP DATABASE,
  fork bombs, pipe-from-internet, namespace deletion, firewall flush…) plus
  transparency warnings (prod namespace, session kills, force flags).
- Blocked proposals never reach the approval queue.
- **Execution is simulate-by-default.** `SENTINEL_EXECUTION_MODE=strict` additionally
  requires `SENTINEL_ALLOW_EXEC=true` and every statement to match an operational
  allowlist. All executions are persisted to an immutable audit trail.

## Tech stack

| Layer | Choice | Why |
|---|---|---|
| API | Express 4 + TypeScript | requested webhook layer, strict typing |
| Persistence | `node:sqlite` (built-in) | production-grade store, zero native deps |
| RAG | local BM25 + tf-idf, heading-weighted | true offline retrieval with citations |
| LLM | Gemini / Groq via OpenAI-compatible tool calling + deterministic fallback | live brains with guaranteed availability |
| Realtime | Server-Sent Events | one-way stream, proxy-friendly |
| Web | Vite · React 18 · Tailwind v4 · GSAP ScrollTrigger | scroll-driven landing + live console |
| Tests | Vitest + Supertest (38) · Playwright (6 E2E) | unit → API → browser pyramid |

## Repository map

```
apps/api                 Express API, agent, RAG, executor, fleet simulation
  src/agent/             tool defs · LLM adapters · sentinel brain · loop
  src/rag/               chunker + BM25/tf-idf retriever
  src/fleet/             service fleet + 8 fault scenarios (ground truth)
  src/executor/          safety analyzer + guarded execution engine
  corpus/                9 runbooks + 3 post-mortems (Markdown)
apps/web                 landing (scroll narrative) + operations console
packages/shared          wire-protocol types (single source of truth)
docs/ARCHITECTURE.md     the deep-dive
plan.md                  the build plan, milestone by milestone
```

## Commands

```bash
npm run dev:api        # API with hot reload (port 8791)
npm run dev:web        # Vite dev server (port 5173, proxies /api)
npm test               # backend unit + API tests (38)
npm run test:e2e       # Playwright browser suite (6)
npm run build          # production builds (shared → api → web)
npm run seed:demo      # fire a demo scenario at a running API
```

## Configuration

| Env | Default | Meaning |
|---|---|---|
| `PORT` | `8791` | API port |
| `SENTINEL_LLM` | `auto` | `auto` \| `gemini` \| `groq` \| `sentinel` |
| `GEMINI_MODEL` | `gemini-flash-latest` | primary brain model |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | fallback brain model |
| `SENTINEL_MAX_STEPS` | `10` | agent loop bound |
| `SENTINEL_EXECUTION_MODE` | `simulate` | `simulate` \| `strict` |
| `SENTINEL_DATA_DIR` | `apps/api/data` | SQLite location |
| `SENTINEL_CORPUS_DIR` | `apps/api/corpus` | knowledge base location |

---

*Built as a complete vertical slice of an agentic-SRE product: real ingestion, real
retrieval, real tool-calling loop, real guardrails, real UI — and a simulation world
honest enough to demo all of it safely.*
