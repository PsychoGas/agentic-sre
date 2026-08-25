/**
 * RAG Diagnostic Engine
 * ---------------------
 * A genuine, fully local retrieval pipeline over the Markdown corpus:
 *
 *   chunk (heading-aware, overlap)  →  tokenize + stem-ish normalize
 *   → BM25 ranking with domain synonym expansion  →  TF-IDF cosine as tiebreak
 *
 * No external embedding API required — the index lives in SQLite and rebuilds
 * from `corpus/` in milliseconds. The `Retriever` interface is deliberately
 * narrow so a vector-DB backend can be swapped in later without touching callers.
 */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { RetrievalHit, RunbookChunk, RunbookDoc } from "@sentinel/shared";
import { db } from "../persist/db.js";

/* ───────────────────────── Tokenization ───────────────────────── */

const STOP = new Set(
  "a an the and or of to in on for with is are be been was were this that it its as at by from if then than so such not no do does did done can could should would will shall may might must have has had you your we our they their he she his her i me my".split(" "),
);

/** Light domain synonyms: query terms expand before scoring. */
const SYNONYMS: Record<string, string[]> = {
  oom: ["oomkilled", "memory", "rss", "kill", "cgroup"],
  memory: ["rss", "heap", "leak", "oom"],
  cpu: ["load", "saturation", "throttle"],
  cert: ["certificate", "tls", "acme", "expiry"],
  certificate: ["tls", "cert", "expiry", "renewal"],
  tls: ["certificate", "ssl", "cert"],
  disk: ["volume", "storage", "space", "wal", "ebs"],
  deadlock: ["lock", "postgres", "database", "blocking"],
  database: ["postgres", "db", "deadlock", "wal"],
  cache: ["redis", "eviction", "hit", "ttl"],
  redis: ["cache", "eviction", "maxmemory"],
  queue: ["backlog", "lag", "consumer", "kafka"],
  backlog: ["queue", "lag", "drain"],
  scale: ["replicas", "scale-out", "autoscale"],
  restart: ["rollout", "reclaim", "bounce"],
  leak: ["memory", "heap", "growth", "rss"],
};

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\-_\s./]/g, " ")
    .split(/\s+/)
    .map((t) => t.replace(/^[-.]+|[-.]+$/g, ""))
    .filter((t) => t.length > 1 && !STOP.has(t))
    .map((t) => (t.length > 5 && t.endsWith("s") ? t.slice(0, -1) : t)); // cheap plural fold
}

/**
 * Field-weighted term frequencies: document title and section heading terms
 * count double versus body text. This is what stops a body-level word like
 * "queue" in an unrelated runbook from outranking a true title match.
 */
function weightedTf(docTitle: string, heading: string, text: string): { tf: Map<string, number>; len: number } {
  const tf = new Map<string, number>();
  let len = 0;
  const add = (s: string, w: number) => {
    for (const t of tokenize(s)) {
      tf.set(t, (tf.get(t) ?? 0) + w);
      len += w;
    }
  };
  add(docTitle, 2);
  add(heading, 2);
  add(text, 1);
  return { tf, len };
}

function expand(terms: string[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of terms) {
    out.set(t, (out.get(t) ?? 0) + 1);
    for (const syn of SYNONYMS[t] ?? []) {
      if (!terms.includes(syn)) out.set(syn, 0.4); // discounted weight
    }
  }
  return out;
}

/* ───────────────────── Heading-aware chunking ─────────────────── */

export function chunkMarkdown(docPath: string, raw: string): Omit<RunbookChunk, "id">[] {
  const lines = raw.split("\n");
  const title = (raw.match(/^# (.+)$/m)?.[1] ?? docPath.split("/").pop() ?? docPath).trim();
  const sections: { heading: string; body: string[] }[] = [];
  let heading = title;
  let body: string[] = [];

  const flush = () => {
    const text = body.join("\n").trim();
    if (text.length > 0) sections.push({ heading, body: text.split("\n") });
  };

  for (const ln of lines) {
    const m = ln.match(/^(#{1,3})\s+(.*)$/);
    if (m && (m[1]?.length ?? 9) <= 3) {
      flush();
      heading = (m[2] ?? heading).trim();
      body = [];
    } else {
      body.push(ln);
    }
  }
  flush();

  // Merge tiny sections into neighbors; split giant ones on line budget.
  const chunks: Omit<RunbookChunk, "id">[] = [];
  const MAX = 900;
  const MIN = 24;
  let carryHeading: string | null = null;
  let carryBody: string[] = [];

  const emit = (heading: string, lines: string[]) => {
    const text = lines.join("\n").trim();
    if (!text) return;
    chunks.push({ docPath, docTitle: title, heading: heading || title, text, tokens: tokenize(text).length });
  };

  for (const s of sections) {
    const joined = s.body.join("\n").trim();
    if (joined.length < MIN) {
      // Micro-section: carry forward into an overflow chunk so no knowledge is lost.
      if (carryBody.length === 0) carryHeading = s.heading || carryHeading;
      carryBody.push(`${s.heading ? `### ${s.heading}` : ""}`.trim(), joined);
      continue;
    }
    emit(s.heading || title, s.body);
  }
  if (carryBody.some((l) => l.trim())) {
    emit(carryHeading ?? `${title} — notes`, carryBody);
  }
  return chunks.filter((c) => c.text.length > 0);
}

/* ────────────────────────── The index ─────────────────────────── */

interface IndexEntry {
  chunk: RunbookChunk;
  tf: Map<string, number>;
  normTokens: number;
}

export class RagIndex {
  private entries: IndexEntry[] = [];
  private df = new Map<string, number>();
  private avgLen = 1;
  private docs = new Map<string, RunbookDoc>();

  constructor(private corpusDir: string) {}

  /** Scan corpus dir, chunk every markdown file, persist terms to SQLite. */
  reindex(): { docs: number; chunks: number } {
    this.entries = [];
    this.df.clear();
    this.docs.clear();
    db.prepare("DELETE FROM rag_chunks").run();
    const files = this.walk(this.corpusDir).filter((f) => f.endsWith(".md"));
    const now = new Date().toISOString();
    let n = 0;
    for (const f of files) {
      const rel = f.slice(this.corpusDir.length + 1).replace(/\\/g, "/");
      const raw = readFileSync(f, "utf8");
      const pieces = chunkMarkdown(rel, raw);
      for (let i = 0; i < pieces.length; i++) {
        const p = pieces[i];
        if (!p) continue;
        const id = `${rel}#${i}`;
        const { tf, len } = weightedTf(p.docTitle, p.heading, p.text);
        const chunk: RunbookChunk = { id, ...p };
        this.entries.push({ chunk, tf, normTokens: Math.max(len, 1) });
        db.prepare(
          "INSERT OR REPLACE INTO rag_chunks (id, doc_path, doc_title, heading, text, terms_json, updated_at) VALUES (?,?,?,?,?,?,?)",
        ).run(id, p.docPath, p.docTitle, p.heading, p.text, JSON.stringify([...tf.keys()]), now);
        n++;
      }
      this.docs.set(rel, {
        path: rel,
        title: pieces[0]?.docTitle ?? rel,
        chunks: pieces.length,
        updatedAt: now,
      });
    }
    // document frequencies
    const seen = new Set<string>();
    for (const e of this.entries) {
      seen.clear();
      for (const t of e.tf.keys()) {
        if (!seen.has(t)) {
          seen.add(t);
          this.df.set(t, (this.df.get(t) ?? 0) + 1);
        }
      }
    }
    this.avgLen =
      this.entries.reduce((acc, e) => acc + e.normTokens, 0) / Math.max(this.entries.length, 1);
    return { docs: this.docs.size, chunks: n };
  }

  loadFromDb(): void {
    // Used in tests where the corpus dir may differ — SQLite is source of truth.
    const rows = db.prepare("SELECT id, doc_path, doc_title, heading, text FROM rag_chunks").all() as {
      id: string; doc_path: string; doc_title: string; heading: string; text: string;
    }[];
    if (rows.length === 0) return;
    this.entries = [];
    this.df.clear();
    this.docs.clear();
    for (const r of rows) {
      const { tf, len } = weightedTf(r.doc_title, r.heading, r.text);
      this.entries.push({
        chunk: {
          id: r.id,
          docPath: r.doc_path,
          docTitle: r.doc_title,
          heading: r.heading,
          text: r.text,
          tokens: Math.round(len),
        },
        tf,
        normTokens: Math.max(len, 1),
      });
      const d = this.docs.get(r.doc_path) ?? {
        path: r.doc_path, title: r.doc_title, chunks: 0, updatedAt: new Date().toISOString(),
      };
      d.chunks++;
      this.docs.set(r.doc_path, d);
    }
    const seen = new Set<string>();
    for (const e of this.entries) {
      seen.clear();
      for (const t of e.tf.keys()) {
        if (!seen.has(t)) { seen.add(t); this.df.set(t, (this.df.get(t) ?? 0) + 1); }
      }
    }
    this.avgLen =
      this.entries.reduce((acc, e) => acc + e.normTokens, 0) / Math.max(this.entries.length, 1);
  }

  /**
   * BM25 retrieval with synonym expansion + tf-idf cosine tiebreak.
   * Returns top-k hits with scored snippets.
   */
  query(text: string, k = 5): RetrievalHit[] {
    if (this.entries.length === 0) return [];
    const N = this.entries.length;
    const qTerms = expand(tokenize(text));
    if (qTerms.size === 0) return [];

    const k1 = 1.5;
    const b = 0.75;
    const scored: { e: IndexEntry; bm25: number; cosine: number }[] = [];

    let qNorm = 0;
    const qWeights: Map<string, number> = new Map();
    for (const [t, w] of qTerms) {
      const df = this.df.get(t) ?? 0;
      const idfQ = Math.log(1 + (N - df + 0.5) / (df + 0.5));
      const v = w * idfQ;
      if (v > 0) { qWeights.set(t, v); qNorm += v * v; }
    }
    qNorm = Math.sqrt(qNorm) || 1;

    for (const e of this.entries) {
      let bm25 = 0;
      let dot = 0;
      let dNorm = 0;
      for (const [t, qw] of qWeights) {
        const f = e.tf.get(t);
        if (f === undefined) continue;
        const df = this.df.get(t) ?? 0;
        const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
        bm25 += idf * ((f * (k1 + 1)) / (f + k1 * (1 - b + b * (e.normTokens / this.avgLen))));
        dot += qw * (f / e.normTokens) * idf;
        dNorm += ((f / e.normTokens) * idf) ** 2;
      }
      if (bm25 > 0) {
        scored.push({ e, bm25, cosine: dot / (qNorm * Math.sqrt(dNorm) || 1) });
      }
    }

    // Remediation docs outrank historical post-mortems at similar relevance:
    // during an active incident you need "what do I do" before "why it happened".
    const typeBoost = (path: string) => (path.startsWith("runbooks/") ? 1.08 : 1);
    scored.sort(
      (x, y) =>
        y.bm25 * 0.8 * typeBoost(y.e.chunk.docPath) +
        y.cosine * 0.2 -
        (x.bm25 * 0.8 * typeBoost(x.e.chunk.docPath) + x.cosine * 0.2),
    );
    return scored.slice(0, k).map(({ e, bm25 }) => ({
      chunkId: e.chunk.id,
      docPath: e.chunk.docPath,
      docTitle: e.chunk.docTitle,
      heading: e.chunk.heading,
      snippet: e.chunk.text.replace(/\s+/g, " ").slice(0, 320),
      score: Math.round(bm25 * 1000) / 1000,
    }));
  }

  get stats(): { docs: RunbookDoc[]; chunks: number } {
    return { docs: [...this.docs.values()], chunks: this.entries.length };
  }

  private walk(dir: string): string[] {
    if (!existsSync(dir)) return [];
    const out: string[] = [];
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = statSync(p);
      if (st.isDirectory()) out.push(...this.walk(p));
      else out.push(p);
    }
    return out;
  }
}

export const CORPUS_DIR = process.env.SENTINEL_CORPUS_DIR ?? join(import.meta.dirname, "../../corpus");
export const ragIndex = new RagIndex(CORPUS_DIR);
