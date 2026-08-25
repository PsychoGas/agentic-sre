# SENTINEL — Architecture Deep-Dive

This document explains how SENTINEL actually works: the data flow, the reasoning
loop, the retrieval engine, and the guardrails. It assumes you've read the
[README](../README.md) quick start.

---

## 1. The incident lifecycle

```
 webhook POST        pipeline.ingest()         AgentRunner            human
─────►  validate ──►  dedupe/fingerprint ──►  bounded tool loop ──►  approve/reject
                      Incident(INV)            steps → proposal       executor → resolved
```

Every state transition is persisted (`node:sqlite`) and broadcast on the SSE hub
(`/api/stream`), so any number of consoles stay in sync in real time.

**States:** `investigating → awaiting_approval → remediating → resolved`
with terminal `rejected` and `failed` branches. A duplicate alert for an already-open
incident returns the existing incident (fingerprint = `service::alertName`).

## 2. Ingestion layer (`routes/api.ts`)

`POST /api/webhooks/alerts` accepts two shapes, validated by one zod schema:

- **Alertmanager**: `{ alerts: [{ labels, annotations, startsAt, fingerprint }] }` —
  labels drive normalization (`alertname`, `service`, `severity`; `page`/`sev1` map
  to critical, etc.).
- **Generic**: `{ name, service, severity, summary, description }`.

Invalid payloads get a 400 with field-level details. Valid ones get
`202 { incidentId }` immediately — investigation is async by design so monitors
never block on agent latency.

## 3. The simulated infrastructure world (`fleet/`)

The fleet is a deterministic simulation, not a mock API surface: 8 services each own

- a **400-line log ring buffer** advanced by a background tick (1.5s), and
- a **live health record** (CPU, memory, p99, error rate) that drifts around
  role-aware baselines.

**Fault scenarios** (`fleet/scenarios.ts`) are the ground truth of the world. Each
declares: the alert it produces, ERROR/WARN signature lines injected into the log
stream, metric mutations, and the canonical `rootCause + runbook + fix script +
rollback + risk`. When a scenario activates, logs bend immediately — which is what
makes investigation meaningful.

Crucially, **the agent never reads scenario state**. The deterministic brain
identifies faults by matching *observed log signatures* against the scenario
registry — the same evidence path an LLM takes.

## 4. RAG diagnostic engine (`rag/retriever.ts`)

A complete local retrieval pipeline — no external embedding API:

1. **Chunking** — heading-aware Markdown splitting with a size budget (900 chars)
   and micro-section carry-forward so no knowledge is dropped. Each chunk keeps
   `docPath`, `docTitle`, `heading`.
2. **Indexing** — field-weighted term frequencies: document title and section
   heading tokens count **2×** versus body text. This is what stops a body-level
   word ("queue" appears in the high-cpu runbook too) from outranking a true title
   match. Terms persist to SQLite (`rag_chunks`), so the index survives restarts
   and can be rebuilt with `POST /api/admin/reindex`.
3. **Querying** — BM25 (k1=1.5, b=0.75) with **domain synonym expansion**
   (oom↔memory↔rss, cert↔tls↔certificate, disk↔volume↔wal…) at discounted weight,
   blended 80/20 with a tf-idf cosine tiebreak. Runbooks get a 1.08 relevance-type
   boost over post-mortems: during an active incident you need "what do I do"
   before "why it happened".

Quality is enforced by tests: every fault scenario's phrasing must retrieve its
own runbook as the top-ranked *runbook* in the top-3 window
(`src/__tests__/rag.test.ts`).

## 5. The agent (`agent/`)

### One contract, three brains

`LLMAdapter.complete(messages, tools)` is the entire brain interface. Implementations:

| Brain | Id | Role |
|---|---|---|
| `OpenAICompatAdapter` | `gemini` | primary — function calling via Gemini's OpenAI-compatible endpoint |
| `OpenAICompatAdapter` | `groq` | fast fallback (`openai/gpt-oss-120b`) |
| `SentinelBrain` | `sentinel` | deterministic state machine; the always-available floor |

`providerChain()` orders them (env-selectable). The pipeline walks the chain on
failure; 429s with `quota|billing` skip retry entirely (permanent), other
429/5xx get one `Retry-After`-aware backoff. Every attempt's trace is persisted,
so the console timeline honestly shows "Gemini failed → Groq rate-limited →
Sentinel solved it".

### The loop (`agent/loop.ts`)

System prompt embeds the alert JSON and the methodology
(*observe → corroborate → consult → propose*), the safety rules, and the exact
output contract (a fenced JSON proposal). The loop:

1. calls the brain,
2. executes any tool calls (`agent/tools.ts`) and appends renders as tool messages,
3. on a no-tool-call turn, parses and schema-validates the proposal
   (`buildProposal`: clamps confidence, normalizes risk/kind, truncates evidence),
4. repeats until proposal, failure, or `SENTINEL_MAX_STEPS`.

Tool outputs are rendered for models (plain text, capped at 6k chars) — the same
renders the console displays, so what you read is what the brain read.

### Tools

`fetch_logs(service, lines, grep)` · `get_metrics(service)` ·
`query_runbooks(query, k)` · `list_services()` — JSON-Schema parameter objects
that translate 1:1 to OpenAI `function` parameters (and would to Anthropic
`input_schema` blocks).

## 6. Safety & execution (`executor/`)

`analyzeScript()` runs each statement through 12 hard-block rules and 6 warnings
(see README). The verdict is attached to the proposal **before** the human
decides; blocked proposals never reach the approval queue.

`pipeline.approve()` creates an Execution record and streams it:

- **simulate mode (default)**: renders per-command output mirroring real tools
  (`kubectl rollout status` → "successfully rolled out", `pg_terminate_backend`
  → result rows). Nothing touches real infrastructure. On success the fault
  scenario deactivates and fleet health recovers — visible in the console within
  seconds.
- **strict mode** (`SENTINEL_EXECUTION_MODE=strict` + `SENTINEL_ALLOW_EXEC=true`):
  runs real statements via `bash -lc`, but only after every statement matches the
  operational allowlist (kubectl read/scale/rollout, cert-manager renew,
  redis-cli/psql).

Every execution line is persisted and emitted as `execution.line` events; the
audit log records who approved what, when, with which safety verdict.

## 7. Realtime (`events/hub.ts`)

One SSE endpoint, seven event types: `incident.created/updated`, `agent.step`,
`proposal.ready`, `execution.line/done`, `fleet.tick`. The console is fully
event-driven between REST fetches (throttled to avoid event-storm refetches).

## 8. Frontend (`apps/web`)

Design system: **"phosphor watch floor"** — indigo-charcoal field, amber-CRT
signal color (semantic green/red reserved for state), Chakra Petch display /
Inter body / JetBrains Mono data, hairline steel borders, fine blueprint grid.

- **Landing** — scroll-driven narrative. Signature moment: the pinned horizontal
  "signal path" where a pulse rides the rail through the five stations as you
  scroll (GSAP ScrollTrigger, `matchMedia`-gated, reduced-motion respected).
  The hero terminal replays a real trace shape; the fleet strip is live API data;
  the demo section fires real scenarios.
- **Console** — the working product: incident feed, live fleet strip, agent
  timeline (streams steps as they happen), proposal card (confidence meter,
  safety verdict, citations, rollback, approve/reject), streaming execution
  terminal, and fault-injection controls.

## 9. Testing pyramid

- **Unit/API (Vitest + Supertest, 38 tests)**: safety rules, RAG relevance per
  scenario, chunker behavior, deterministic brain solving all 8 faults,
  webhook validation/dedupe, full lifecycle (fire → investigate → approve →
  execute → resolve), rejection flow.
- **E2E (Playwright, 6 specs)**: landing journey (hero, counters, pinned
  pipeline, demo, architecture) and the console lifecycle through the real UI —
  including clicking Approve and watching the execution terminal succeed.
- Test isolation: `SENTINEL_DATA_DIR` points at a temp dir; `SENTINEL_LLM=sentinel`
  keeps CI offline-deterministic.

## 10. Deliberate limits (honesty section)

- The fleet is a simulation; "strict" execution is real but allowlist-narrow.
- Retrieval is lexical (BM25/tf-idf), not dense embeddings — swap `RagIndex`
  behind its narrow interface for a vector DB when corpus scale demands it.
- One SQLite file, WAL mode — right-sized for a single-region control plane;
  graduate to Postgres when multi-writer scale arrives.
